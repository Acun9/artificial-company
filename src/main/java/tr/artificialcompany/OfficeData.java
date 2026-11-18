package tr.artificialcompany;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

final class OfficeData {
    private OfficeData() {}

    record Registration(String company, String project, String name, String username, String password) {}
    record Login(String username, String password) {}
    record NewMember(String name, String username, String password) {}
    record NewTask(String title, String description, Long assigneeId, LocalDate dueDate) {}
    record Submission(String evidence, Integer version) {}
    record Review(String decision, String reason, Integer version) {}

    record Member(long id, String name, String role) {}
    record Named(long id, String name) {}
    record Event(String status, String actor, Instant at, String note) {}
    record Task(long id, String title, String description, long assigneeId, LocalDate dueDate,
                String status, int version, List<Event> history) {}
    record State(Member user, Named company, Named project, List<Member> members, List<Task> tasks) {}
}
