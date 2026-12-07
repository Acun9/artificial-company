package tr.artificialcompany;

import static org.junit.jupiter.api.Assertions.*;
import static org.junit.jupiter.api.Assumptions.assumeTrue;
import static tr.artificialcompany.ProjectAgentJobs.*;

import java.util.UUID;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.transaction.support.TransactionTemplate;

class ProjectAgentJobsTest {
    @Test
    void tracksScopedWorkAndItsFilesThroughNestedAndSequentialDelivery(@TempDir Path workspaces) {
        var url = System.getenv("AC_JOB_TEST_DB_URL");
        assumeTrue(url != null && !url.isBlank(), "set AC_JOB_TEST_DB_URL for PostgreSQL job tests");
        var source = new DriverManagerDataSource(url, System.getenv("AC_JOB_TEST_DB_USER"),
                System.getenv("AC_JOB_TEST_DB_PASSWORD"));
        var db = new JdbcTemplate(source);
        var transaction = new TransactionTemplate(new DataSourceTransactionManager(source));
        var jobs = new ProjectAgentJobs(db);
        transaction.executeWithoutResult(tx -> {
            tx.setRollbackOnly();
            String schema = "agent_jobs_" + UUID.randomUUID().toString().replace("-", "");
            db.execute("CREATE SCHEMA " + schema);
            db.execute("SET LOCAL search_path TO " + schema);
            new ResourceDatabasePopulator(new ClassPathResource("schema.sql")).execute(source);

            var project = createProject(db);
            var otherProject = createProject(db);
            var siblingProject = addProject(db, project.companyId());
            var human = accessFor(db, project);
            var developer = new RosterRole("developer", 0);
            var tester = new RosterRole("tester", 1);
            addRoster(db, project, developer, "codex-developer");
            addRoster(db, project, tester, "codex-tester");
            var parent = jobs.requestHuman(human, developer, "owner work", new Display("Developer", null, null));
            assertEquals(new Participant("human", human.user().id()), parent.caller());
            assertEquals("queued", parent.status());
            assertEquals("codex-developer", jobs.work(project, parent.id()).model());
            assertTrue(jobs.list(otherProject).isEmpty());
            assertTrue(jobs.list(siblingProject).isEmpty());
            assertThrows(ApiFailure.class, () -> jobs.start(otherProject, parent.id()));
            assertThrows(ApiFailure.class, () -> jobs.start(siblingProject, parent.id()));
            assertThrows(ApiFailure.class, () -> jobs.deliver(project, parent.id()));

            assertEquals("running", jobs.start(project, parent.id()).status());
            assertThrows(ApiFailure.class, () -> jobs.start(project, parent.id()));
            assertThrows(ApiFailure.class, () -> jobs.requestChild(project, parent.id(), tester, tester,
                    "mismatched caller", new Display("Tester", null, null)));
            var child = jobs.requestChild(project, parent.id(), developer, tester, "child work",
                    new Display("Tester", "Example plugin", "example"));
            assertEquals(new Participant("agent", parent.id()), child.caller());
            assertEquals(parent.id(), child.parentJobId());
            assertEquals("Example plugin", child.pluginName());
            assertEquals("waiting", jobs.work(project, parent.id()).job().status());
            assertThrows(ApiFailure.class, () -> jobs.succeed(project, parent.id(), "too early"));
            jobs.start(project, child.id());
            var succeeded = jobs.succeed(project, child.id(), "child answer");
            assertEquals("succeeded", succeeded.status());
            assertNotNull(succeeded.completedAt());
            assertNull(succeeded.finishedAt());
            assertNull(succeeded.recipient());

            var successor = jobs.handoff(project, child.id(), developer, "follow-up",
                    new Display("Follower", null, null));
            var handedOff = jobs.work(project, child.id()).job();
            assertEquals("handed_off", handedOff.status());
            assertEquals(new Participant("agent", successor.id()), handedOff.recipient());
            assertEquals(successor.id(), handedOff.nextJobId());
            assertEquals(new Participant("agent", child.id()), successor.caller());
            assertEquals(child.id(), successor.previousJobId());
            assertEquals(parent.id(), successor.parentJobId());
            assertEquals("child answer", jobs.work(project, child.id()).deliverable());
            assertThrows(ApiFailure.class, () -> jobs.deliver(project, child.id()));
            jobs.start(project, successor.id());
            jobs.succeed(project, successor.id(), "successor answer");
            assertEquals(new Participant("agent", parent.id()), jobs.deliver(project, successor.id()).recipient());
            assertEquals("running", jobs.work(project, parent.id()).job().status());

            var failedChild = jobs.requestChild(project, parent.id(), developer, tester, "another child",
                    new Display("Tester", null, null));
            jobs.start(project, failedChild.id());
            var failed = jobs.fail(project, failedChild.id(), "timed_out");
            assertEquals("failed", failed.status());
            assertNull(failed.recipient());
            assertEquals("timed_out", jobs.work(project, failedChild.id()).failure());
            assertEquals("running", jobs.work(project, parent.id()).job().status());

            jobs.succeed(project, parent.id(), "final answer");
            var delivered = jobs.deliver(project, parent.id());
            assertEquals("delivered", delivered.status());
            assertEquals(new Participant("human", human.user().id()), delivered.recipient());
            assertNotNull(delivered.finishedAt());
            assertEquals("final answer", new ProjectAgentJobs(db).work(project, parent.id()).deliverable());

            addRoster(db, project, new RosterRole("manager", 2), "codex-manager");
            var manager = jobs.requestManagerBrief(human, "A project brief");
            var responses = new ArrayDeque<>(List.of(
                    "{\"action\":\"delegate\",\"target\":\"developer:0\",\"instructions\":\"Draft the work\"}",
                    "{\"action\":\"handoff\",\"target\":\"tester:1\",\"instructions\":\"Review it\",\"answer\":\"Draft answer\"}",
                    "{\"action\":\"deliver\",\"answer\":\"Reviewed answer\"}",
                    "{\"action\":\"deliver\",\"answer\":\"Final approved answer\"}"));
            var models = new java.util.ArrayList<String>();
            var execution = new ProjectAgentExecution(jobs, (workspace, request) -> {
                assertTrue(workspace.startsWith(workspaces));
                assertTrue(Files.isDirectory(workspace));
                models.add(request.model());
                if (models.size() == 3) assertTrue(request.prompt().contains("Draft answer"));
                if (models.size() == 4) assertTrue(request.prompt().contains("Reviewed answer"));
                return new LocalCodexJobRunner.Result(LocalCodexJobRunner.Outcome.SUCCEEDED, 0,
                        responses.remove(), false, "", false);
            }, workspaces);
            execution.run(project, manager.id());
            assertEquals(List.of("codex-manager", "codex-developer", "codex-tester", "codex-manager"), models);
            assertEquals("Final approved answer", jobs.work(project, manager.id()).deliverable());
            assertEquals(new Participant("human", human.user().id()), jobs.work(project, manager.id()).job().recipient());

            addRoster(db, siblingProject, new RosterRole("manager", 0), "different-manager");
            var staffing = jobs.requestManagerBrief(human, "Add a developer named Ada");
            var staffingReplies = new ArrayDeque<>(List.of(
                    "{\"action\":\"create_agent\",\"name\":\"Ada\",\"model\":\"codex-developer\"}",
                    "{\"action\":\"deliver\",\"answer\":\"Ada is on the roster\"}"));
            new ProjectAgentExecution(jobs, (workspace, request) ->
                    new LocalCodexJobRunner.Result(LocalCodexJobRunner.Outcome.SUCCEEDED, 0,
                            staffingReplies.remove(), false, "", false), workspaces).run(project, staffing.id());
            assertEquals("Ada is on the roster", jobs.work(project, staffing.id()).deliverable());
            assertEquals(List.of("Ada"), db.queryForList(
                    "SELECT agent_name FROM ac_project_agent_role WHERE project_id = ? AND agent_name IS NOT NULL",
                    String.class, project.projectId()));
            var foreignStaffing = jobs.requestManagerBrief(human, "Attempt creation in a different project");
            new ProjectAgentExecution(jobs, (workspace, request) ->
                    new LocalCodexJobRunner.Result(LocalCodexJobRunner.Outcome.SUCCEEDED, 0,
                            "{\"action\":\"create_agent\",\"name\":\"Aside\",\"model\":\"codex-developer\",\"projectId\":"
                                    + siblingProject.projectId() + "}", false, "", false), workspaces)
                    .run(project, foreignStaffing.id());
            assertEquals("invalid_response", jobs.work(project, foreignStaffing.id()).failure());
            assertEquals(List.of(new RosterRole("manager", 0)), jobs.roster(siblingProject));
            var review = jobs.requestRepositoryReview(human, 123L);
            var reviewExecution = new ProjectAgentExecution(jobs, (workspace, request) ->
                    new LocalCodexJobRunner.Result(LocalCodexJobRunner.Outcome.SUCCEEDED, 0,
                            "{\"kind\":\"repository_review\",\"findings\":[{\"file\":\"missing.js\",\"summary\":\"Invalid path\"}]}",
                            false, "", false), workspaces);
            reviewExecution.runReview(project, review.id(), () -> java.util.Map.of("calculator.js", "return 1;"));
            assertEquals("invalid_response", jobs.work(project, review.id()).failure());
            assertTrue(jobs.work(project, review.id()).repositoryReview());
            var completedReview = jobs.requestRepositoryReview(human, 123L);
            String findings = """
                    {"kind":"repository_review","findings":[
                      {"file":"calculator.js","summary":"Addition subtracts instead."},
                      {"file":"src/format.py","summary":"Uppercase function returns lowercase."}
                    ]}
                    """;
            var executionWithFindings = new ProjectAgentExecution(jobs, (workspace, request) -> {
                assertTrue(request.prompt().contains("calculator.js"));
                assertTrue(request.prompt().contains("src/format.py"));
                return new LocalCodexJobRunner.Result(LocalCodexJobRunner.Outcome.SUCCEEDED, 0,
                        findings, false, "", false);
            }, workspaces);
            executionWithFindings.runReview(project, completedReview.id(), () -> java.util.Map.of(
                    "calculator.js", "export const add = (a, b) => a - b;",
                    "src/format.py", "def uppercase(text): return text.lower()"));
            var completedWork = jobs.work(project, completedReview.id());
            assertEquals("delivered", completedWork.job().status());
            assertEquals(RepositoryReviewReport.parse(findings), RepositoryReviewReport.parse(completedWork.deliverable()));
            var followUp = jobs.requestReviewFollowUp(human, completedReview.id(), 1);
            assertEquals("manager", followUp.rosterRole());
            assertTrue(jobs.work(project, followUp.id()).input().contains("src/format.py"));
            assertTrue(jobs.work(project, followUp.id()).input().contains("Uppercase function returns lowercase."));
            assertFalse(jobs.work(project, followUp.id()).input().contains("calculator.js"));
            var selected = jobs.reviewFinding(human, completedReview.id(), 1);
            assertEquals(123L, selected.repositoryId());
            var verification = new ProjectAgentExecution(jobs, (workspace, request) -> {
                String liveModel = System.getenv("AC_TEST_VERIFICATION_CODEX_MODEL");
                if (liveModel != null && !liveModel.isBlank()) {
                    var result = new LocalCodexJobRunner(workspaces, java.time.Duration.ofMinutes(2), 64 * 1024,
                            LocalCodexJobRunner::codexCommand).run(
                            new LocalCodexJobRunner.Job(workspace, liveModel, request.prompt()));
                    assertEquals(LocalCodexJobRunner.Outcome.SUCCEEDED, result.outcome(), result::logs);
                    return result;
                }
                String answer;
                if (request.prompt().startsWith("Assign")) {
                    assertTrue(request.prompt().contains("src/format.py"));
                    answer = "{\"target\":\"tester:1\"}";
                } else {
                    assertTrue(request.prompt().contains("return text.upper()"));
                    answer = "{\"confirmed\":false,\"observation\":\"The file now calls upper().\"}";
                }
                return new LocalCodexJobRunner.Result(LocalCodexJobRunner.Outcome.SUCCEEDED, 0,
                        answer, false, "", false);
            }, workspaces);
            verification.runVerification(project, followUp.id(), selected, () -> "return text.upper()");
            var managerWork = jobs.work(project, followUp.id());
            assertNotNull(managerWork.job().nextJobId(), managerWork::failure);
            var verified = jobs.work(project, managerWork.job().nextJobId());
            assertNotEquals(selected.reviewer().role(), verified.job().rosterRole());
            assertEquals("delivered", verified.job().status());
            assertEquals("src/format.py", verified.job().sourceFile());
            assertTrue(verified.input().startsWith("Verify the finding against the current file."));
            assertEquals(followUp.id(), verified.job().caller().id());
            assertTrue(verified.deliverable().contains("Not confirmed"));
            assertTrue(verified.deliverable().contains("upper()"));
            var malformedFollowUp = jobs.requestReviewFollowUp(human, completedReview.id(), 1);
            var malformedAssignment = new ProjectAgentExecution(jobs, (workspace, request) ->
                    new LocalCodexJobRunner.Result(LocalCodexJobRunner.Outcome.SUCCEEDED, 0,
                            "I will assign the tester.", false, "", false), workspaces);
            malformedAssignment.runVerification(project, malformedFollowUp.id(), selected, () -> "return text.upper()");
            var failedVerification = jobs.work(project, malformedFollowUp.id());
            assertEquals("invalid_response", failedVerification.failure());
            assertNull(failedVerification.job().nextJobId());
            assertThrows(ApiFailure.class, () -> jobs.requestReviewFollowUp(human, completedReview.id(), 2));
            assertThrows(ApiFailure.class, () -> jobs.requestReviewFollowUp(human, review.id(), 0));
            var rejected = jobs.requestManagerBrief(human, "Invalid target test");
            var invalid = new ProjectAgentExecution(jobs, (workspace, request) ->
                    new LocalCodexJobRunner.Result(LocalCodexJobRunner.Outcome.SUCCEEDED, 0,
                            "{\"action\":\"delegate\",\"target\":\"developer:99\",\"instructions\":\"Invalid\"}",
                            false, "", false), workspaces);
            invalid.run(project, rejected.id());
            assertEquals("failed", jobs.work(project, rejected.id()).job().status());
            assertEquals("invalid_response", jobs.work(project, rejected.id()).failure());

            var abandoned = jobs.requestManagerBrief(human, "Interrupted by restart");
            jobs.start(project, abandoned.id());
            var abandonedChild = jobs.requestChild(project, abandoned.id(), new RosterRole("manager", 2),
                    developer, "Child left waiting", new Display("Developer", null, null));
            db.update("UPDATE ac_project_agent_job SET lease_until = clock_timestamp() - interval '1 second' WHERE id = ?",
                    abandoned.id());
            jobs.expireLeases();
            assertEquals("interrupted", jobs.work(project, abandoned.id()).failure());
            assertEquals("interrupted", jobs.work(project, abandonedChild.id()).failure());
            assertEquals("delivered", jobs.work(project, manager.id()).job().status());
            var seatManager = jobs.requestManagerBrief(human, "Seat the team");
            jobs.start(project, seatManager.id());
            var siblingOwner = accessFor(db, siblingProject);
            var otherManager = jobs.requestManagerBrief(siblingOwner, "Seat another team");
            jobs.start(siblingProject, otherManager.id());
            jobs.seatWorker(project, seatManager.id(), human.user().id(), null, null);
            jobs.seatWorker(project, seatManager.id(), null, "Mira", null);
            var seating = jobs.requestManagerBrief(siblingOwner, "Seat a new human worker named Deniz");
            var seatReplies = new ArrayDeque<>(List.of(
                    "{\"action\":\"seat_worker\",\"name\":\"Deniz\"}",
                    "{\"action\":\"deliver\",\"answer\":\"Deniz is seated.\"}"));
            new ProjectAgentExecution(jobs, (workspace, request) ->
                    new LocalCodexJobRunner.Result(LocalCodexJobRunner.Outcome.SUCCEEDED, 0,
                            seatReplies.remove(), false, "", false), workspaces).run(siblingProject, seating.id());
            assertEquals("Deniz is seated.", jobs.work(siblingProject, seating.id()).deliverable());
            assertEquals(new ProjectAgentJobs.TableSeat(3, "human", "Deniz", null),
                    jobs.tableSeats(project.companyId()).get(2));
            jobs.seatWorker(project, seatManager.id(), null, null, developer);
            jobs.seatWorker(project, seatManager.id(), null, null, tester);
            for (int i = 0; i < 3; i++) {
                var slot = new RosterRole("developer", i);
                addRoster(db, siblingProject, slot, "model-" + i);
                jobs.seatWorker(siblingProject, otherManager.id(), null, null, slot);
            }
            var full = jobs.tableSeats(project.companyId());
            assertEquals(8, full.size());
            assertEquals(3, full.stream().filter(seat -> seat.kind().equals("human")).count());
            assertThrows(ApiFailure.class, () -> jobs.seatWorker(project, seatManager.id(), null, "Ninth", null));
            var extra = new RosterRole("tester", 3);
            addRoster(db, siblingProject, extra, "extra-model");
            assertThrows(ApiFailure.class, () -> jobs.seatWorker(siblingProject, otherManager.id(), null, null, extra));
            assertEquals(full, jobs.tableSeats(siblingProject.companyId()));
            assertTrue(jobs.tableSeats(otherProject.companyId()).isEmpty());
        });
    }

    private Project createProject(JdbcTemplate db) {
        long company = db.queryForObject("INSERT INTO ac_company (name) VALUES ('Test') RETURNING id", Long.class);
        return addProject(db, company);
    }

    private Project addProject(JdbcTemplate db, long company) {
        long project = db.queryForObject("INSERT INTO ac_project (company_id, name) VALUES (?, 'Test') RETURNING id",
                Long.class, company);
        return new Project(company, project);
    }

    private OfficeAccess.Scope accessFor(JdbcTemplate db, Project project) {
        long id = db.queryForObject("""
                INSERT INTO ac_member (company_id, project_id, name, username, password_hash, role)
                VALUES (?, ?, 'Owner', ?, 'unused', 'owner') RETURNING id
                """, Long.class, project.companyId(), project.projectId(), "owner-" + project.projectId() + "@example.test");
        return new OfficeAccess(db, false).forUser(id);
    }

    private void addRoster(JdbcTemplate db, Project project, RosterRole role, String model) {
        db.update("INSERT INTO ac_project_agent_role (company_id, project_id, role, position, model) VALUES (?, ?, ?, ?, ?)",
                project.companyId(), project.projectId(), role.role(), role.position(), model);
    }
}
