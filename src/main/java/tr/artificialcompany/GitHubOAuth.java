package tr.artificialcompany;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.servlet.http.HttpSession;
import java.net.URI;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.Optional;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.util.UriComponentsBuilder;
import org.springframework.web.util.WebUtils;

@Component
class GitHubOAuth {
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final String SESSION_KEY = GitHubOAuth.class.getName();
    private final String clientId;
    private final String clientSecret;
    private final String callback;
    private final RestClient http;

    @Autowired
    GitHubOAuth(@Value("${AC_GITHUB_CLIENT_ID:}") String clientId,
                @Value("${AC_GITHUB_CLIENT_SECRET:}") String clientSecret,
                @Value("${AC_GITHUB_CALLBACK_URL:}") String callback) {
        this(clientId, clientSecret, callback, client());
    }

    GitHubOAuth(String clientId, String clientSecret, String callback, RestClient http) {
        this.clientId = clientId;
        this.clientSecret = clientSecret;
        this.callback = callback;
        this.http = http;
    }

    private static RestClient client() {
        var client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
        var factory = new JdkClientHttpRequestFactory(client);
        factory.setReadTimeout(Duration.ofSeconds(10));
        return RestClient.builder().requestFactory(factory).build();
    }

    boolean configured() {
        return !clientId.isBlank() && !clientSecret.isBlank() && !callback.isBlank();
    }

    record Pending(long member, long company, String state, String verifier, String organization, Instant expires) {}

    URI begin(HttpSession session, long member, long company, String organization) {
        if (!configured()) throw new ApiFailure(org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE, "github.unconfigured");
        if (organization != null && !organization.isBlank()) {
            organization = organization.trim();
            if (!organization.matches("[A-Za-z0-9][A-Za-z0-9-]{0,38}")) throw ApiFailure.invalid("request.invalidInput");
        } else {
            organization = null;
        }
        var pending = new Pending(member, company, random(), random(), organization, Instant.now().plusSeconds(600));
        synchronized (WebUtils.getSessionMutex(session)) {
            session.setAttribute(SESSION_KEY, pending);
        }
        var url = UriComponentsBuilder.fromUriString("https://github.com/login/oauth/authorize")
                .queryParam("client_id", clientId).queryParam("redirect_uri", callback)
                .queryParam("state", pending.state()).queryParam("code_challenge", challenge(pending.verifier()))
                .queryParam("code_challenge_method", "S256").queryParam("prompt", "select_account");
        if (organization != null) url.queryParam("scope", "read:org");
        return url.build().encode().toUri();
    }

    Optional<Pending> consume(HttpSession session, long member, long company, String state) {
        synchronized (WebUtils.getSessionMutex(session)) {
            if (!(session.getAttribute(SESSION_KEY) instanceof Pending pending)
                    || pending.member() != member || pending.company() != company || !pending.state().equals(state))
                return Optional.empty();
            session.removeAttribute(SESSION_KEY);
            return pending.expires().isAfter(Instant.now()) ? Optional.of(pending) : Optional.empty();
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record Account(long id, String login) {}
    @JsonIgnoreProperties(ignoreUnknown = true)
    private record Token(@JsonProperty("access_token") String value) {}
    @JsonIgnoreProperties(ignoreUnknown = true)
    private record Membership(String role, String state, Account organization) {}

    Account verify(Pending pending, String code) {
        var form = new LinkedMultiValueMap<String, String>();
        form.add("client_id", clientId);
        form.add("client_secret", clientSecret);
        form.add("redirect_uri", callback);
        form.add("code", code);
        form.add("code_verifier", pending.verifier());
        Token token = http.post().uri("https://github.com/login/oauth/access_token")
                .contentType(MediaType.APPLICATION_FORM_URLENCODED).accept(MediaType.APPLICATION_JSON)
                .body(form).retrieve().body(Token.class);
        if (token == null || token.value() == null || token.value().isBlank()) throw new IllegalStateException();
        Account account;
        if (pending.organization() == null) {
            account = get("/user", token.value(), Account.class);
        } else {
            Membership membership = get("/user/memberships/orgs/" + pending.organization(), token.value(), Membership.class);
            if (membership == null || !"active".equals(membership.state()) || !"admin".equals(membership.role()))
                throw new IllegalStateException();
            account = membership.organization();
        }
        if (account == null || account.id() <= 0 || account.login() == null || account.login().isBlank()
                || account.login().length() > 100) throw new IllegalStateException();
        return account;
    }

    private <T> T get(String path, String token, Class<T> type) {
        return http.get().uri("https://api.github.com" + path)
                .headers(h -> h.setBearerAuth(token)).header("User-Agent", "ArtificialCompany")
                .header("Accept", "application/vnd.github+json").retrieve().body(type);
    }

    private static String random() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private static String challenge(String verifier) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
