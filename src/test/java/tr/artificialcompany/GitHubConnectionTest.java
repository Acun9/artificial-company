package tr.artificialcompany;

import java.net.URI;
import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;
import org.springframework.web.util.UriComponentsBuilder;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.*;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

class GitHubConnectionTest {
    private final RestClient.Builder builder = RestClient.builder();
    private final MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
    private final GitHubOAuth oauth = new GitHubOAuth("client", "secret",
            "http://127.0.0.1:8080/api/company/github/callback", builder.build());
    private final MockHttpSession session = new MockHttpSession();

    @Test
    void authorizationUsesPkceAndSessionBoundSingleUseState() {
        var parameters = UriComponentsBuilder.fromUri(oauth.begin(session, 1, 7, null)).build().getQueryParams();
        assertEquals("S256", parameters.getFirst("code_challenge_method"));
        assertNotNull(parameters.getFirst("code_challenge"));
        String state = parameters.getFirst("state");
        assertTrue(oauth.consume(new MockHttpSession(), 1, 7, state).isEmpty());
        assertTrue(oauth.consume(session, 1, 7, "bad-state").isEmpty());
        assertTrue(oauth.consume(session, 999, 7, state).isEmpty());
        assertTrue(oauth.consume(session, 1, 8, state).isEmpty());
        assertTrue(oauth.consume(session, 1, 7, state).isPresent());
        assertTrue(oauth.consume(session, 1, 7, state).isEmpty());
    }

    @Test
    void verifiesPersonalIdentityWithGitHubBeforePersisting() {
        var pending = start(null);
        tokenExchange();
        server.expect(requestTo("https://api.github.com/user"))
                .andExpect(header("Authorization", "Bearer provider-token"))
                .andRespond(withSuccess("{\"id\":21,\"login\":\"octocat\"}", MediaType.APPLICATION_JSON));
        assertEquals(new GitHubOAuth.Account(21, "octocat"), oauth.verify(pending, "sample-code"));
        server.verify();
    }

    @Test
    void ordinaryOrganizationMembersCannotBindAnOrganization() {
        var pending = start("my-org");
        tokenExchange();
        server.expect(requestTo("https://api.github.com/user/memberships/orgs/my-org"))
                .andRespond(withSuccess("{\"state\":\"active\",\"role\":\"member\",\"organization\":{\"id\":22,\"login\":\"my-org\"}}", MediaType.APPLICATION_JSON));
        assertThrows(IllegalStateException.class, () -> oauth.verify(pending, "sample-code"));
        server.verify();
    }

    @Test
    void anActiveAdminCanConnectTheOrganizationAccount() {
        var pending = start("my-org");
        tokenExchange();
        server.expect(requestTo("https://api.github.com/user/memberships/orgs/my-org"))
                .andExpect(header("Authorization", "Bearer provider-token"))
                .andRespond(withSuccess("{\"state\":\"active\",\"role\":\"admin\",\"organization\":{\"id\":22,\"login\":\"My-Org\"}}", MediaType.APPLICATION_JSON));
        assertEquals(new GitHubOAuth.Account(22, "My-Org"), oauth.verify(pending, "sample-code"));
        server.verify();
    }

    @Test
    void expiredAuthorizationCannotComplete() {
        var expired = new GitHubOAuth.Pending(1, 7, "state", "verifier", null, Instant.EPOCH);
        session.setAttribute(GitHubOAuth.class.getName(), expired);
        assertTrue(oauth.consume(session, 1, 7, "state").isEmpty());
    }

    @Test
    void oauthErrorInSuccessfulHttpResponseDoesNotAuthenticate() {
        var pending = start(null);
        server.expect(requestTo("https://github.com/login/oauth/access_token"))
                .andRespond(withSuccess("{\"error\":\"bad_verification_code\"}", MediaType.APPLICATION_JSON));
        assertThrows(IllegalStateException.class, () -> oauth.verify(pending, "sample-code"));
        server.verify();
    }

    private GitHubOAuth.Pending start(String org) {
        URI url = oauth.begin(session, 1, 7, org);
        String state = UriComponentsBuilder.fromUri(url).build().getQueryParams().getFirst("state");
        return oauth.consume(session, 1, 7, state).orElseThrow();
    }

    private void tokenExchange() {
        server.expect(requestTo("https://github.com/login/oauth/access_token"))
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_FORM_URLENCODED))
                .andRespond(withSuccess("{\"access_token\":\"provider-token\",\"token_type\":\"bearer\"}", MediaType.APPLICATION_JSON));
    }
}
