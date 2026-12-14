package tr.artificialcompany;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import tools.jackson.databind.JsonNode;

final class OfficeData {
    private OfficeData() {}

    record Registration(String company, String project, String name, String email, String username, String password) {}
    record Login(String email, String username, String password) {}
    record NewMember(String name, String email, String username, String password) {}
    record LayoutUpdate(JsonNode managerDeskCount) {
        int validatedCount() {
            if (managerDeskCount == null || !managerDeskCount.isIntegralNumber() || !managerDeskCount.canConvertToInt()) {
                throw ApiFailure.invalid("office.managerDeskCount");
            }
            int count = managerDeskCount.intValue();
            if (count < 0 || count > 2) {
                throw ApiFailure.invalid("office.managerDeskCount");
            }
            return count;
        }
    }
    record InitialScore(int points, String reason) {}
    record NewTask(String title, String description, Long assigneeId, LocalDate dueDate, JsonNode initialPoints,
                   String scoreReason, Long reviewerId) {}
    record ReviewerUpdate(Long reviewerId) {}
    record Submission(String evidence, Integer version) {}
    record StartTask(Integer version) {}
    record PickUpFiles(List<Long> taskIds) {}
    record FilePickup(long id, long memberId, int files) {}
    record WorkFiles(long memberId, long newestTaskId, int waiting, int working, int pending) {}
    record Review(String decision, String reason, Integer version) {}
    record OpenHelp(Long taskId, String summary) {}
    record OfferHelp(String note) {}
    record VerifyHelp(JsonNode points, String reason) {}
    record HelpOffer(long helperId, String helper, String note, boolean accepted, Integer contributionPoints) {}
    record HelpRequest(long taskId, long requesterId, String requester, String summary, boolean open, List<HelpOffer> offers) {}
    record PerformanceEntry(long memberId, String member, String category, int points, String taskTitle, String reason) {}
    record ScoreAction(String reason, JsonNode points) {}
    record ScoreEvent(int phase, String actor, String reason, Integer points, Instant at) {}
    record ScoreReview(long taskId, String taskTitle, InitialScore initialScore, String nextAction, List<ScoreEvent> history) {}
    record AgentDesk(long id, String name, boolean assignedToYou) {}
    record NewAgentDraft(Long agentId) {}
    record AgentDraft(long id, String agent, int taskVersion, String evidenceExcerpt, Instant at, boolean currentSubmission) {}
    record NewAgentRequest(UUID clientKey, String name) {}
    record AgentRequest(long id, String name, String status, String requester, String parent, String reviewer,
                        String reviewReason) {}
    record AgentControls(boolean setPermissions, boolean reviewRequests, List<Long> allowedEmployees,
                         List<AgentRequest> requests) {}
    record ChangeAgentPermission(Boolean allowed) {}
    record ReviewAgentRequest(String decision, String reason) {}
    record WeeklyRole(long memberId, int seat, Instant startsAt, Instant endsAt, String reason, Long earnedPoints,
                      boolean drawnByLot) {}
    record WeeklyCandidacy(boolean available, boolean optedIn) {}
    record ChangeCandidacy(Boolean optedIn) {}
    record PublishAppearance(String preset) {}
    record WeeklyAppearance(String preset, String ownPreset, boolean canPublish) {}

    record Member(long id, String name, String role, Long defaultReviewerId) {}
    record Named(long id, String name) {}
    record Event(String status, String actor, Instant at, String note) {}
    record Task(long id, String title, String description, long assigneeId, Long reviewerId, LocalDate dueDate,
                String status, int version, InitialScore initialScore, AgentDraft agentDraft, List<AgentDraft> agentDrafts,
                List<Event> history) {}
    record State(Member user, Named company, Named project, int managerDeskCount, List<Member> members, List<Task> tasks,
                 List<HelpRequest> helpRequests, List<PerformanceEntry> performance, List<ScoreReview> scoreReviews,
                 List<AgentDesk> agents, List<AgentRequest> ownAgentRequests, AgentControls agentControls,
                 List<WeeklyRole> weeklyRoles, WeeklyCandidacy weeklyCandidacy, List<Long> weeklyRanking,
                 WeeklyAppearance weeklyAppearance, List<FilePickup> filePickups, List<WorkFiles> workFiles,
                 Named agentProject, List<Named> textProjects, List<ProjectAgentJobs.Job> agentJobs,
                 List<ProjectAgentJobs.DeskAgent> deskAgents, List<ProjectAgentJobs.TableSeat> tableSeats) {}
}
