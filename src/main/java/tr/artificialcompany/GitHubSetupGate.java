package tr.artificialcompany;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Component
class GitHubSetupGate implements WebMvcConfigurer, HandlerInterceptor {
    private final JdbcTemplate db;

    GitHubSetupGate(JdbcTemplate db) {
        this.db = db;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(this).addPathPatterns("/api/**")
                .excludePathPatterns("/api/login", "/api/register", "/api/logout",
                        "/api/company/github", "/api/company/github/**").order(10);
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        var session = request.getSession(false);
        if (session != null && session.getAttribute("accountId") instanceof Long id) {
            boolean pending = Boolean.TRUE.equals(db.queryForObject("""
                    SELECT EXISTS (
                        SELECT 1 FROM ac_member m JOIN ac_company c ON c.id = m.company_id
                        WHERE m.id = ? AND c.guided_setup AND NOT EXISTS (
                            SELECT 1 FROM ac_company_github g WHERE g.company_id = c.id))
                    """, Boolean.class, id));
            if (pending) throw new ApiFailure(HttpStatus.PRECONDITION_REQUIRED, "github.required");
        }
        return true;
    }
}
