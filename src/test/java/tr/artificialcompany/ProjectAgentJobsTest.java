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
    void oneCompanyTeamHandlesSeparateHandoffsOnTwoProjects(@TempDir Path workspaces) {
        withDatabase(db -> {
            var jobs = new ProjectAgentJobs(db);
            var alpha = createProject(db);
            var beta = addProject(db, alpha.companyId());
            var owner = accessFor(db, alpha);
            addRoster(db, alpha, new RosterRole("manager", 0), "lead");
            addRoster(db, alpha, new RosterRole("developer", 1), "dev");
            for (var project : List.of(alpha, beta)) {
                String tag = project.equals(alpha) ? "alpha" : "beta";
                var selected = new OfficeAccess(db, false).agentProject(owner, project.projectId());
                var root = jobs.requestManagerBrief(selected, "Deliver a draft");
                new ProjectAgentExecution(jobs, (dir, request) -> {
                    assertTrue(List.of("lead", "dev").contains(request.model()));
                    String reply = request.model().endsWith("lead")
                            ? "{\"action\":\"handoff\",\"target\":\"developer:1\",\"instructions\":\"Write\",\"answer\":\"Plan\"}"
                            : "{\"action\":\"deliver\",\"answer\":\"" + tag + " draft\"}";
                    return new LocalCodexJobRunner.Result(LocalCodexJobRunner.Outcome.SUCCEEDED, 0, reply, false, "", false);
                }, workspaces).run(project, root.id());
                assertEquals(tag + " draft", jobs.finalWork(project, root.id()).deliverable());
                assertEquals(owner.user().id(), jobs.finalWork(project, root.id()).job().recipient().id());
                assertEquals(2, jobs.usage(project, root.id()).calls());
                assertEquals(2, jobs.list(selected).size());
                assertThrows(ApiFailure.class, () -> jobs.work(project.equals(alpha) ? beta : alpha, root.id()));
            }
        });
    }

    @Test
    void existingProjectsMergeOnceWithoutLosingSeatsOrRepeatedDevelopers() {
        withDatabase(db -> {
            var alpha = createProject(db);
            var beta = addProject(db, alpha.companyId());
            var other = createProject(db);
            for (var project : List.of(alpha, beta, other)) {
                db.update("""
                        INSERT INTO ac_project_agent_role(company_id,project_id,role,position,model,agent_name)
                        SELECT ?, ?, role, pos, model, name FROM (VALUES
                            ('manager',0,?,NULL), ('developer',1,'dev',NULL), ('developer',2,'dev',NULL),
                            ('developer',1000000,'dev','Atlas')) AS roles(role,pos,model,name)
                        """, project.companyId(), project.projectId(), project.equals(beta) ? "lead-beta" : "lead");
            }
            db.update("""
                    INSERT INTO ac_company_table_seat(company_id, seat, kind, name, agent_role, agent_position, agent_project_id)
                    VALUES (?, 1, 'agent', 'Atlas', 'developer', 1000000, ?)
                    """, alpha.companyId(), beta.projectId());
            var jobs = new ProjectAgentJobs(db);
            var owner = accessFor(db, alpha);
            long oldJob = db.queryForObject("""
                    INSERT INTO ac_project_agent_job(company_id,project_id,human_caller_id,roster_role,roster_position,model,input,name)
                    VALUES (?,?,?,'developer',1000000,'dev','Previous brief','Atlas') RETURNING id
                    """, Long.class, beta.companyId(), beta.projectId(), owner.user().id());
            var schema = new ResourceDatabasePopulator(new ClassPathResource("schema.sql"));
            schema.execute(db.getDataSource());
            assertEquals(5, jobs.roster(alpha).size());
            assertEquals(jobs.roster(alpha), jobs.roster(beta));
            assertEquals(4, jobs.roster(other).size());
            var atlas = jobs.work(beta, oldJob);
            assertEquals("Previous brief", atlas.input());
            assertEquals(List.of("Atlas"), jobs.agentNames(alpha, new RosterRole("developer", atlas.job().rosterPosition())));
            assertEquals(atlas.job().rosterPosition(), db.queryForObject(
                    "SELECT agent_position FROM ac_company_table_seat WHERE company_id = ?", Integer.class, alpha.companyId()));
            db.update("UPDATE ac_company_agent_role SET active = false WHERE company_id = ?", alpha.companyId());
            schema.execute(db.getDataSource());
            assertTrue(jobs.roster(alpha).isEmpty());
        });
    }

    @Test
    void onlyGrantedMembersCanReadTextAcrossDelegationAndHandoff() {
        withDatabase(db -> {
            var jobs = new ProjectAgentJobs(db);
            var project = createProject(db);
            var owner = accessFor(db, project);
            var employee = employeeFor(db, project);
            var peer = employeeFor(db, project);
            var manager = new RosterRole("manager", 0);
            var dev = new RosterRole("developer", 1);
            var tester = new RosterRole("tester", 2);
            addRoster(db, project, manager, "lead");
            addRoster(db, project, dev, "dev");
            addRoster(db, project, tester, "qa");
            var root = jobs.requestManagerBrief(owner, "Write a checklist");
            jobs.start(project, root.id());
            var draft = jobs.requestChild(project, root.id(), manager, dev, "Draft", new Display("Dev", "Editor", "icon"));
            jobs.start(project, draft.id());
            jobs.succeed(project, draft.id(), "Plan");
            var check = jobs.handoff(project, draft.id(), tester, "Verify", new Display("QA", null, null));
            jobs.start(project, check.id());
            jobs.succeed(project, check.id(), "Three steps");
            jobs.deliver(project, check.id());
            assertThrows(ApiFailure.class, () -> jobs.detailWork(employee, root.id()));
            assertTrue(jobs.list(employee).stream().noneMatch(Job::canReadDetail));
            allowText(db, employee, true);
            assertTrue(jobs.list(employee).stream().allMatch(Job::canReadDetail));
            assertNull(jobs.list(employee).get(1).pluginName());
            assertEquals("Draft", jobs.detailWork(employee, draft.id()).input());
            assertEquals("Three steps", jobs.detailWork(employee, check.id()).deliverable());
            assertThrows(ApiFailure.class, () -> jobs.detailWork(peer, check.id()));
            allowText(db, employee, false);
            assertThrows(ApiFailure.class, () -> jobs.detailWork(employee, check.id()));
            assertEquals("Three steps", jobs.detailWork(owner, check.id()).deliverable());
        });
    }

    @Test
    void sharingAnotherProjectLeavesUnclassifiedHistoryAndHumanMembershipPrivate() {
        withDatabase(db -> {
            var alpha = createProject(db);
            var beta = addProject(db, alpha.companyId());
            var access = new OfficeAccess(db, false);
            var jobs = new ProjectAgentJobs(db);
            var owner = access.agentProject(accessFor(db, alpha), beta.projectId());
            var employee = employeeFor(db, alpha);
            addRoster(db, beta, new RosterRole("manager", 0), "lead");
            long legacy = db.queryForObject("""
                    INSERT INTO ac_project_agent_job(company_id, project_id, human_caller_id, roster_role,
                        roster_position, model, input, name) VALUES (?, ?, ?, 'manager', 0, 'lead', 'Old brief', 'Lead')
                    RETURNING id
                    """, Long.class, beta.companyId(), beta.projectId(), owner.user().id());
            var text = jobs.requestManagerBrief(owner, "Shared instructions");
            assertThrows(ApiFailure.class, () -> access.agentProject(employee, beta.projectId()));
            db.update("INSERT INTO ac_project_text_reader(member_id, project_id, company_id) VALUES (?, ?, ?)",
                    employee.user().id(), beta.projectId(), beta.companyId());
            var reader = access.agentProject(employee, beta.projectId());
            assertEquals("Shared instructions", jobs.detailWork(reader, text.id()).input());
            assertEquals("Old brief", jobs.detailWork(owner, legacy).input());
            assertThrows(ApiFailure.class, () -> jobs.detailWork(reader, legacy));
            assertEquals(alpha.projectId(), access.forUser(employee.user().id()).project().id());
            assertEquals(1, db.queryForObject("SELECT count(*) FROM ac_project_membership WHERE member_id = ?",
                    Integer.class, employee.user().id()));
            allowText(db, reader, false);
            assertThrows(ApiFailure.class, () -> jobs.detailWork(reader, text.id()));
            assertThrows(ApiFailure.class, () -> access.agentProject(employee, beta.projectId()));
        });
    }

    @Test
    void cancelStopsTheActiveChildAndKeepsTheCompletedDelivery() {
        withDatabase(db -> {
            var jobs = new ProjectAgentJobs(db);
            var project = createProject(db);
            var owner = accessFor(db, project);
            var lead = new RosterRole("manager", 0);
            var worker = new RosterRole("developer", 1);
            addRoster(db, project, lead, "manager");
            addRoster(db, project, worker, "dev");
            var root = jobs.requestManagerBrief(owner, "Draft");
            jobs.start(project, root.id());
            var first = jobs.requestChild(project, root.id(), lead, worker, "One", new Display("Dev", null, null));
            jobs.start(project, first.id());
            jobs.succeed(project, first.id(), "Evidence");
            jobs.deliver(project, first.id());
            var next = jobs.requestChild(project, root.id(), lead, worker, "Two", new Display("Dev", null, null));
            jobs.start(project, next.id());
            jobs.cancel(project, root.id());
            assertEquals("cancelled", jobs.work(project, root.id()).failure());
            assertEquals("cancelled", jobs.work(project, next.id()).failure());
            assertEquals("Evidence", jobs.work(project, first.id()).deliverable());
            assertFalse(jobs.renew(project, root.id()));
            assertThrows(ApiFailure.class, () -> jobs.cancel(project, root.id()));
        });
    }

    @Test
    void singleVerifierIsAssignedWithoutAnExtraCall(@TempDir Path workspaces) {
        withDatabase(db -> {
            var jobs = new ProjectAgentJobs(db);
            var project = createProject(db);
            var owner = accessFor(db, project);
            var manager = new RosterRole("manager", 0);
            addRoster(db, project, manager, "lead");
            addRoster(db, project, new RosterRole("tester", 1), "tester");
            var root = jobs.requestManagerBrief(owner, "Follow up");
            var finding = new ReviewFinding(1L, manager, new RepositoryReviewReport.Finding("demo.js", "Missing line"), "demo.js");
            new ProjectAgentExecution(jobs, (dir, request) -> {
                assertEquals("tester", request.model());
                return new LocalCodexJobRunner.Result(LocalCodexJobRunner.Outcome.SUCCEEDED, 0,
                        "{\"confirmed\":false,\"observation\":\"The line is here.\"}", false, "", false);
            }, workspaces).runVerification(project, root.id(), finding, () -> "line");
            assertEquals(1, jobs.usage(project, root.id()).calls());
            assertEquals("delivered", jobs.finalWork(project, root.id()).job().status());
        });
    }

    @Test
    void reviewSizeErrorIsActionable(@TempDir Path workspaces) {
        withDatabase(db -> {
            var jobs = new ProjectAgentJobs(db);
            var project = createProject(db);
            var owner = accessFor(db, project);
            addRoster(db, project, new RosterRole("manager", 0), "lead");
            var review = jobs.requestRepositoryReview(owner, 7L);
            new ProjectAgentExecution(jobs, (dir, request) -> fail("Over-budget input must not call a model"), workspaces)
                    .runReview(project, review.id(), () -> { throw ApiFailure.invalid("repositoryReview.tooLarge"); });
            assertEquals("review_too_large", jobs.work(project, review.id()).failure());
        });
    }

    @Test
    void managerReceivesBothContributionsIncludingHandoff(@TempDir Path workspaces) {
        withDatabase(db -> {
            var jobs = new ProjectAgentJobs(db);
            var project = createProject(db);
            var owner = accessFor(db, project);
            addRoster(db, project, new RosterRole("manager", 0), "lead");
            addRoster(db, project, new RosterRole("developer", 1), "dev");
            addRoster(db, project, new RosterRole("tester", 2), "test");
            var root = jobs.requestManagerBrief(owner, "Combine both contributions");
            var responses = new ArrayDeque<>(List.of(
                    "{\"action\":\"delegate\",\"target\":\"developer:1\",\"instructions\":\"First\"}",
                    "{\"action\":\"handoff\",\"target\":\"tester:2\",\"instructions\":\"Check\",\"answer\":\"Draft\"}",
                    "{\"action\":\"deliver\",\"answer\":\"First evidence\"}",
                    "{\"action\":\"delegate\",\"target\":\"developer:1\",\"instructions\":\"Second\"}",
                    "{\"action\":\"deliver\",\"answer\":\"Second evidence\"}",
                    "{\"action\":\"deliver\",\"answer\":\"Combined\"}"));
            new ProjectAgentExecution(jobs, (dir, request) -> {
                if (responses.size() == 1) {
                    assertTrue(request.prompt().contains("First evidence"));
                    assertTrue(request.prompt().contains("Second evidence"));
                    assertTrue(request.prompt().contains("tester"));
                }
                return new LocalCodexJobRunner.Result(LocalCodexJobRunner.Outcome.SUCCEEDED, 0,
                        responses.remove(), false, """
                        {"type":"turn.completed","usage":{"input_tokens":40,"cached_input_tokens":15,"output_tokens":8}}
                        """, false);
            }, workspaces).run(project, root.id());
            assertEquals("Combined", jobs.work(project, root.id()).deliverable());
            assertEquals(6, db.queryForObject("SELECT count(*) FROM ac_model_call", Integer.class));
            var usage = jobs.usage(project, root.id());
            assertEquals(6, usage.calls());
            assertEquals(240, usage.inputTokens());
            assertEquals(90, usage.cachedTokens());
            assertEquals(48, usage.outputTokens());
        });
    }

    @Test
    void seatingFinishesWithoutASecondModelCall(@TempDir Path workspaces) {
        withDatabase(db -> {
            var jobs = new ProjectAgentJobs(db);
            var project = createProject(db);
            var owner = accessFor(db, project);
            addRoster(db, project, new RosterRole("manager", 0), "lead");
            var root = jobs.requestManagerBrief(owner, "Seat Deniz");
            var prompts = new java.util.ArrayList<String>();
            new ProjectAgentExecution(jobs, (dir, request) -> {
                prompts.add(request.prompt());
                return prompts.size() == 1 ? new LocalCodexJobRunner.Result(LocalCodexJobRunner.Outcome.SUCCEEDED, 0,
                        "{\"action\":\"seat_worker\",\"name\":\"Deniz\"}", false, "", false)
                        : new LocalCodexJobRunner.Result(LocalCodexJobRunner.Outcome.TIMED_OUT, null, "", false, "", false);
            }, workspaces).run(project, root.id());
            assertEquals("delivered", jobs.work(project, root.id()).job().status());
            assertEquals(1, prompts.size());
            assertNull(jobs.usage(project, root.id()).inputTokens());
            assertTrue(jobs.work(project, root.id()).deliverable().contains("Deniz"));
            assertEquals(1, jobs.tableSeats(project.companyId()).size());
        });
    }

    @Test
    void tracksScopedWorkAndItsFilesThroughNestedAndSequentialDelivery(@TempDir Path workspaces) {
        withDatabase(db -> exerciseJobs(db, workspaces));
    }

    private void withDatabase(java.util.function.Consumer<JdbcTemplate> test) {
        var url = System.getenv("AC_JOB_TEST_DB_URL");
        assumeTrue(url != null && !url.isBlank(), "set AC_JOB_TEST_DB_URL for PostgreSQL job tests");
        var source = new DriverManagerDataSource(url, System.getenv("AC_JOB_TEST_DB_USER"),
                System.getenv("AC_JOB_TEST_DB_PASSWORD"));
        var db = new JdbcTemplate(source);
        var transaction = new TransactionTemplate(new DataSourceTransactionManager(source));
        transaction.executeWithoutResult(tx -> {
            tx.setRollbackOnly();
            String schema = "agent_jobs_" + UUID.randomUUID().toString().replace("-", "");
            db.execute("CREATE SCHEMA " + schema);
            db.execute("SET LOCAL search_path TO " + schema);
            new ResourceDatabasePopulator(new ClassPathResource("schema.sql")).execute(source);
            test.accept(db);
        });
    }

    private void exerciseJobs(JdbcTemplate db, Path workspaces) {
            var jobs = new ProjectAgentJobs(db);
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
            assertTrue(jobs.list(accessFor(db, otherProject)).isEmpty());
            assertTrue(jobs.list(new OfficeAccess(db, false).agentProject(human, siblingProject.projectId())).isEmpty());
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

            var staffing = jobs.requestManagerBrief(human, "Add a developer named Ada");
            var staffingReplies = new ArrayDeque<>(List.of(
                    "{\"action\":\"create_agent\",\"name\":\"Ada\",\"model\":\"codex-developer\"}",
                    "{\"action\":\"deliver\",\"answer\":\"Ada is on the roster\"}"));
            new ProjectAgentExecution(jobs, (workspace, request) ->
                    new LocalCodexJobRunner.Result(LocalCodexJobRunner.Outcome.SUCCEEDED, 0,
                            staffingReplies.remove(), false, "", false), workspaces).run(project, staffing.id());
            assertEquals("Ada is on the roster", jobs.work(project, staffing.id()).deliverable());
            assertEquals(List.of("Ada"), jobs.roster(siblingProject).stream()
                    .flatMap(role -> jobs.agentNames(siblingProject, role).stream()).toList());
            assertTrue(jobs.roster(otherProject).isEmpty());
            var foreignStaffing = jobs.requestManagerBrief(human, "Attempt creation in a different project");
            new ProjectAgentExecution(jobs, (workspace, request) ->
                    new LocalCodexJobRunner.Result(LocalCodexJobRunner.Outcome.SUCCEEDED, 0,
                            "{\"action\":\"create_agent\",\"name\":\"Aside\",\"model\":\"codex-developer\",\"projectId\":"
                                    + siblingProject.projectId() + "}", false, "", false), workspaces)
                    .run(project, foreignStaffing.id());
            assertEquals("invalid_response", jobs.work(project, foreignStaffing.id()).failure());
            assertEquals(jobs.roster(project), jobs.roster(siblingProject));
            assertEquals(4, jobs.roster(siblingProject).size());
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
            executionWithFindings.runReview(project, completedReview.id(), () -> {
                jobs.saveSource(project, completedReview.id(), new GitHubReviewSource.Source(123L, "sample/repo",
                        "a".repeat(40), List.of("calculator.js", "src/format.py:1-1")));
                return java.util.Map.of(
                    "calculator.js", "export const add = (a, b) => a - b;",
                    "src/format.py", "def uppercase(text): return text.lower()");
            });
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
            assertEquals("src/format.py:1-1", selected.selection());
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
            var reader = employeeFor(db, project);
            allowText(db, reader, true);
            for (long privateId : List.of(completedReview.id(), followUp.id(), verified.job().id())) {
                assertThrows(ApiFailure.class, () -> jobs.detailWork(reader, privateId));
                var visible = jobs.list(reader).stream().filter(j -> j.id() == privateId).findFirst().orElseThrow();
                assertFalse(visible.canReadDetail());
                assertNull(visible.sourceFile());
            }
            assertEquals("src/format.py", jobs.detailWork(human, verified.job().id()).job().sourceFile());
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
            var seatReplies = new ArrayDeque<>(List.of("{\"action\":\"seat_worker\",\"name\":\"Deniz\"}"));
            new ProjectAgentExecution(jobs, (workspace, request) ->
                    new LocalCodexJobRunner.Result(LocalCodexJobRunner.Outcome.SUCCEEDED, 0,
                            seatReplies.remove(), false, "", false), workspaces).run(siblingProject, seating.id());
            assertEquals("Deniz is seated.", jobs.work(siblingProject, seating.id()).deliverable());
            assertEquals(new ProjectAgentJobs.TableSeat(3, "human", "Deniz", null),
                    jobs.tableSeats(project.companyId()).get(2));
            jobs.seatWorker(project, seatManager.id(), null, null, developer);
            jobs.seatWorker(project, seatManager.id(), null, null, tester);
            for (int i = 0; i < 3; i++) {
                var slot = new RosterRole("developer", i + 5);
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

    private OfficeAccess.Scope employeeFor(JdbcTemplate db, Project project) {
        long id = db.queryForObject("""
                INSERT INTO ac_member (company_id, project_id, name, username, password_hash, role)
                VALUES (?, ?, 'Employee', ?, 'unused', 'employee') RETURNING id
                """, Long.class, project.companyId(), project.projectId(), UUID.randomUUID() + "@example.test");
        db.update("INSERT INTO ac_project_membership(member_id, project_id, company_id) VALUES (?, ?, ?)",
                id, project.projectId(), project.companyId());
        return new OfficeAccess(db, false).forUser(id);
    }

    private void allowText(JdbcTemplate db, OfficeAccess.Scope employee, boolean allowed) {
        db.update(allowed ? "INSERT INTO ac_project_text_reader(member_id, project_id, company_id) VALUES (?, ?, ?)"
                        : "DELETE FROM ac_project_text_reader WHERE member_id = ? AND project_id = ? AND company_id = ?",
                employee.user().id(), employee.project().id(), employee.company().id());
    }

    private OfficeAccess.Scope accessFor(JdbcTemplate db, Project project) {
        long id = db.queryForObject("""
                INSERT INTO ac_member (company_id, project_id, name, username, password_hash, role)
                VALUES (?, ?, 'Owner', ?, 'unused', 'owner') RETURNING id
                """, Long.class, project.companyId(), project.projectId(), "owner-" + project.projectId() + "@example.test");
        db.update("""
                INSERT INTO ac_project_membership(member_id, project_id, company_id)
                SELECT ?, id, company_id FROM ac_project WHERE company_id = ?
                """, id, project.companyId());
        return new OfficeAccess(db, false).forUser(id);
    }

    private void addRoster(JdbcTemplate db, Project project, RosterRole role, String model) {
        db.update("INSERT INTO ac_company_agent_role (company_id, role, position, model) VALUES (?, ?, ?, ?)",
                project.companyId(), role.role(), role.position(), model);
    }
}
