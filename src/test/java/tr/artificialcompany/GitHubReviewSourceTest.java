package tr.artificialcompany;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.content;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import java.security.KeyPairGenerator;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

class GitHubReviewSourceTest {
    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void fetchesRequestedFilesFromTheCurrentDefaultBranchWithARepositoryScopedToken(boolean selectedFileOnly)
            throws Exception {
        var db = new LinkedAccount();
        var builder = RestClient.builder().baseUrl("https://api.github.com");
        var server = MockRestServiceServer.bindTo(builder).build();
        String url = "https://api.github.com";
        String tree = "a".repeat(40);
        String first = "b".repeat(40);
        String second = "c".repeat(40);
        server.expect(requestTo(url + "/app/installations?per_page=100&page=1"))
                .andRespond(json("""
                        [{"id":99,"account":{"id":90},"suspended_at":null,"permissions":{"contents":"read"}},
                         {"id":33,"account":{"id":22},"suspended_at":null,"permissions":{"contents":"read"}}]
                        """));
        server.expect(requestTo(url + "/app/installations/33/access_tokens"))
                .andExpect(content().json("""
                        {"permissions":{"metadata":"read"}}
                        """))
                .andRespond(json("""
                        {"token":"list-token","permissions":{"metadata":"read"}}
                        """));
        server.expect(requestTo(url + "/installation/repositories?per_page=100&page=1"))
                .andRespond(json("""
                        {"repositories":[{"id":7,"owner":{"id":22},"full_name":"company/private-test","default_branch":"main"}]}
                        """));
        server.expect(requestTo(url + "/app/installations/33/access_tokens"))
                .andExpect(content().json("""
                        {"repository_ids":[7],"permissions":{"metadata":"read","contents":"read"}}
                        """))
                .andRespond(json("""
                        {"token":"read-token","permissions":{"metadata":"read","contents":"read"}}
                        """));
        String repo = url + "/repos/company/private-test";
        server.expect(requestTo(repo + "/commits/main"))
                .andRespond(json("{\"sha\":\"" + "d".repeat(40) + "\",\"commit\":{\"tree\":{\"sha\":\"" + tree + "\"}}}"));
        server.expect(requestTo(repo + "/git/trees/" + tree + "?recursive=1"))
                .andRespond(json("""
                        {"tree":[{"path":"a.js","type":"blob","mode":"100644","size":3,"sha":"%s"},
                                 {"path":"src/b.py","type":"blob","mode":"100644","size":3,"sha":"%s"}]}
                        """.formatted(first, second)));
        if (!selectedFileOnly) {
            server.expect(requestTo(repo + "/git/blobs/" + first)).andRespond(json("""
                    {"encoding":"base64","content":"Zm9v"}
                    """));
        }
        server.expect(requestTo(repo + "/git/blobs/" + second)).andRespond(json("""
                {"encoding":"base64","content":"YmFy"}
                """));

        var source = source(db, builder);
        if (selectedFileOnly) {
            var selected = source.snapshot(11L, 7L, List.of("src/b.py:1-1"));
            assertEquals(Map.of("src/b.py", "bar"), selected.files());
            assertEquals("company/private-test", selected.source().repository());
            assertEquals("d".repeat(40), selected.source().revision());
            assertEquals(List.of("src/b.py:1-1"), selected.source().paths());
        } else {
            assertEquals(Map.of("a.js", "foo", "src/b.py", "bar"), source.snapshot(11L, 7L, List.of()).files());
        }
        server.verify();
    }

    @Test
    void rejectsAnUnexpectedWritePermissionOnAnInstallationToken() throws Exception {
        var db = new LinkedAccount();
        var builder = RestClient.builder().baseUrl("https://api.github.com");
        var server = MockRestServiceServer.bindTo(builder).build();
        server.expect(requestTo("https://api.github.com/app/installations?per_page=100&page=1"))
                .andRespond(withSuccess("""
                        [{"id":33,"account":{"id":22},"suspended_at":null,"permissions":{"contents":"read"}}]
                        """, MediaType.APPLICATION_JSON));
        server.expect(requestTo("https://api.github.com/app/installations/33/access_tokens"))
                .andRespond(withSuccess("""
                        {"token":"stub","permissions":{"metadata":"read","issues":"write"}}
                        """, MediaType.APPLICATION_JSON));
        var source = source(db, builder);

        assertThrows(ApiFailure.class, () -> source.repositories(11L));
        server.verify();
    }

    @Test
    void lineRangesAreInclusiveAndNeverSilentlyShortened() {
        assertEquals("two\nthree", ReviewSelection.parse("dir/a.js:2-3").excerpt("one\r\ntwo\r\nthree\nfour"));
        assertThrows(ApiFailure.class, () -> ReviewSelection.parse("a.js:2-4").excerpt("one\ntwo"));
        for (String invalid : List.of("a.js:2-1", "a.js:0-1", "../a.js", ".private/a.js", "x.jpg", "a.js:1-2:3")) {
            assertThrows(ApiFailure.class, () -> ReviewSelection.parse(invalid));
        }
        assertThrows(ApiFailure.class, () -> ReviewSelection.validate(List.of("a.js", "a.js:2-4")));
    }

    private static GitHubReviewSource source(JdbcTemplate db, RestClient.Builder builder) throws Exception {
        var key = KeyPairGenerator.getInstance("RSA").generateKeyPair().getPrivate();
        return new GitHubReviewSource(db, "44", key, builder.build());
    }

    private static org.springframework.test.web.client.ResponseCreator json(String body) {
        return withSuccess(body, MediaType.APPLICATION_JSON);
    }

    private static class LinkedAccount extends JdbcTemplate {
        @Override
        public <T> List<T> queryForList(String sql, Class<T> type, Object... args) {
            assertEquals(List.of(11L), List.of(args));
            return List.of(type.cast(22L));
        }
    }
}
