package tr.artificialcompany;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import jakarta.servlet.RequestDispatcher;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.ImportAutoConfiguration;
import org.springframework.boot.jdbc.autoconfigure.DataSourceAutoConfiguration;
import org.springframework.boot.jdbc.autoconfigure.JdbcTemplateAutoConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.TestExecutionListeners;
import org.springframework.test.context.support.DependencyInjectionTestExecutionListener;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(controllers = OfficeApi.class, properties = {"spring.datasource.password=", "spring.sql.init.mode=never"})
@Import({Accounts.class, Tasks.class, HelpBoard.class, OfficeAccess.class, Performance.class, ScoreReviews.class,
        Agents.class, WeeklySelection.class, ProjectAgentJobs.class})
@ImportAutoConfiguration({DataSourceAutoConfiguration.class, JdbcTemplateAutoConfiguration.class})
@TestExecutionListeners(DependencyInjectionTestExecutionListener.class)
class ApiLanguageTest {
    @Autowired MockMvc mvc;

    @ParameterizedTest
    @CsvSource({
            ", en, Company name is required.",
            "fr-FR, en, Company name is required.",
            "tr-TR, tr, Şirket adı boş bırakılamaz."
    })
    void localizesFieldErrorsForTheRequestedLanguage(String preference, String language, String message) throws Exception {
        var request = post("/api/register").contentType("application/json").content("{}");
        if (preference != null) {
            request.header("Accept-Language", preference);
        }
        mvc.perform(request)
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value(message))
                .andExpect(header().string("Content-Language", language));
    }

    @Test
    void aNewCompanyCannotSkipSetupBySendingALegacyUsername() throws Exception {
        mvc.perform(post("/api/register").contentType("application/json").content("""
                {"company":"Example","project":"Work","name":"Owner","username":"owner","password":"abcdefgh"}
                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("Email is required."));
    }

    @Test
    void localizesTheFrameworkErrorWhenTheOfficeStateCannotBeLoaded() throws Exception {
        mvc.perform(get("/error").accept("application/json").header("Accept-Language", "tr")
                        .requestAttr(RequestDispatcher.ERROR_REQUEST_URI, "/api/state")
                        .requestAttr(RequestDispatcher.ERROR_STATUS_CODE, 500))
                .andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.error").value("Sunucu isteği tamamlayamadı. Yeniden deneyin."));
    }
}
