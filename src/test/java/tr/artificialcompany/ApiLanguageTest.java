package tr.artificialcompany;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import jakarta.servlet.RequestDispatcher;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.ImportAutoConfiguration;
import org.springframework.boot.autoconfigure.jdbc.DataSourceAutoConfiguration;
import org.springframework.boot.autoconfigure.jdbc.JdbcTemplateAutoConfiguration;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.TestExecutionListeners;
import org.springframework.test.context.support.DependencyInjectionTestExecutionListener;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(controllers = OfficeApi.class, properties = {"spring.datasource.password=", "spring.sql.init.mode=never"})
@Import({Accounts.class, Tasks.class, OfficeAccess.class})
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
    void localizesTheFrameworkErrorWhenTheOfficeStateCannotBeLoaded() throws Exception {
        mvc.perform(get("/error").accept("application/json").header("Accept-Language", "tr")
                        .requestAttr(RequestDispatcher.ERROR_REQUEST_URI, "/api/state")
                        .requestAttr(RequestDispatcher.ERROR_STATUS_CODE, 500))
                .andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.error").value("Sunucu isteği tamamlayamadı. Yeniden deneyin."));
    }
}
