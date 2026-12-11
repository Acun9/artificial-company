package tr.artificialcompany;

import org.springframework.web.client.RestClientException;
import java.io.IOException;
import java.net.http.HttpClient;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.PrivateKey;
import java.security.Signature;
import java.security.spec.PKCS8EncodedKeySpec;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Service
class GitHubReviewSource {
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final Base64.Encoder JWT_ENCODER = Base64.getUrlEncoder().withoutPadding();
    private static final String CONTENTS_READ = "read";
    private static final int PAGE_SIZE = 100;
    private static final int MAX_PAGES = 10;
    private static final int MAX_BYTES = 18_000;
    static final int MAX_FILES = 20;
    private static final int MAX_RESPONSE = 1_000_000;

    record Repository(long id, String fullName) {}
    private record Installation(long id, long accountId) {}
    private record RepositoryDetails(Repository repository, String defaultBranch) {}

    private final JdbcTemplate db;
    private final String appId;
    private final PrivateKey key;
    private final RestClient http;

    @Autowired
    GitHubReviewSource(JdbcTemplate db, @Value("${AC_GITHUB_APP_ID:}") String appId,
            @Value("${AC_GITHUB_APP_PRIVATE_KEY_FILE:}") String privateKeyFile) {
        this(db, appId, loadKey(privateKeyFile), client());
    }

    GitHubReviewSource(JdbcTemplate db, String appId, PrivateKey key, RestClient http) {
        this.db = db;
        this.appId = appId;
        this.key = key;
        this.http = http;
    }

    private static RestClient client() {
        var client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
        var factory = new JdkClientHttpRequestFactory(client);
        factory.setReadTimeout(Duration.ofSeconds(10));
        return RestClient.builder().baseUrl("https://api.github.com").requestFactory(factory).build();
    }

    List<Repository> repositories(long companyId) {
        return list(installation(companyId)).stream().map(RepositoryDetails::repository).toList();
    }

    record Source(long repositoryId, String repository, String revision, List<String> paths) {}
    record Snapshot(Source source, Map<String, String> files) {}

    Snapshot snapshot(long companyId, long repositoryId, List<String> paths) {
        var selection = ReviewSelection.validate(paths);
        var installation = installation(companyId);
        var selected = list(installation).stream().filter(repo -> repo.repository().id() == repositoryId)
                .findFirst().orElseThrow(GitHubReviewSource::missing);
        String token = token(installation, List.of(repositoryId), true);
        String[] name = selected.repository().fullName().split("/");
        var commit = get("/repos/{owner}/{repo}/commits/{branch}", token, name[0], name[1], selected.defaultBranch());
        String revision = sha(commit.path("sha"));
        String treeSha = sha(commit.path("commit").path("tree").path("sha"));
        var tree = get("/repos/{owner}/{repo}/git/trees/{sha}?recursive=1", token, name[0], name[1], treeSha);
        if (tree.path("truncated").asBoolean() || !tree.path("tree").isArray()) throw tooLarge();
        var files = new LinkedHashMap<String, String>();
        int remaining = MAX_BYTES;
        int candidates = 0;
        for (var file : tree.path("tree")) {
            if (!"blob".equals(file.path("type").asText()) || !List.of("100644", "100755").contains(file.path("mode").asText())) continue;
            String path = file.path("path").asText();
            var part = selection.get(path);
            if ((!selection.isEmpty() && part == null) || !reviewable(path)) continue;
            boolean range = part != null && part.first() != 0;
            if (++candidates > MAX_FILES || file.path("size").asLong(-1) < 0
                    || file.path("size").asLong() > (range ? MAX_RESPONSE : remaining)) throw tooLarge();
            var blob = get("/repos/{owner}/{repo}/git/blobs/{sha}", token, name[0], name[1], sha(file.path("sha")));
            if (!"base64".equals(blob.path("encoding").asText())) throw unavailable();
            String source = decode(blob.path("content").asText());
            if (range) source = part.excerpt(source);
            remaining -= source.getBytes(StandardCharsets.UTF_8).length + path.getBytes(StandardCharsets.UTF_8).length;
            if (remaining < 0) throw tooLarge();
            files.put(path, source);
        }
        if (!selection.isEmpty() && !files.keySet().equals(selection.keySet())) {
            throw ApiFailure.invalid("repositoryReview.selection");
        }
        if (files.isEmpty()) throw missing();
        return new Snapshot(new Source(repositoryId, selected.repository().fullName(), revision,
                selection.isEmpty() ? List.copyOf(files.keySet()) : List.copyOf(paths)), files);
    }

    static boolean reviewable(String path) {
        if (path.length() > 512 || path.contains("\\") || path.contains(":") || path.chars().anyMatch(Character::isISOControl)) return false;
        for (String part : path.split("/", -1)) {
            if (part.isBlank() || part.startsWith(".")) return false;
        }
        return path.matches("(?i).+\\.(java|js|mjs|cjs|jsx|ts|tsx|py|go|rs|rb|php|cs|kt|swift|c|h|cpp|hpp|sql|html|css|vue)$");
    }

    private Installation installation(long companyId) {
        if (key == null || !appId.matches("[1-9][0-9]*")) throw unavailable();
        long accountId = db.queryForList("SELECT github_id FROM ac_company_github WHERE company_id = ?",
                Long.class, companyId).stream().findFirst().orElseThrow(GitHubReviewSource::missing);
        String appJwt = jwt();
        for (int page = 1; page <= MAX_PAGES; page++) {
            var entries = get("/app/installations?per_page=100&page={page}", appJwt, page);
            if (!entries.isArray()) throw unavailable();
            for (var entry : entries) {
                long id = entry.path("id").asLong();
                if (id > 0 && entry.path("account").path("id").asLong(-1) == accountId
                        && entry.path("suspended_at").isNull()
                        && CONTENTS_READ.equals(entry.path("permissions").path("contents").asText())) {
                    return new Installation(id, accountId);
                }
            }
            if (entries.size() < PAGE_SIZE) break;
        }
        throw missing();
    }

    private List<RepositoryDetails> list(Installation installation) {
        String token = token(installation, List.of(), false);
        var repos = new LinkedHashMap<Long, RepositoryDetails>();
        for (int page = 1; page <= MAX_PAGES; page++) {
            var response = get("/installation/repositories?per_page=100&page={page}", token, page);
            var entries = response.path("repositories");
            if (!entries.isArray()) throw unavailable();
            for (var entry : entries) {
                long id = entry.path("id").asLong();
                String name = entry.path("full_name").asText();
                String branch = entry.path("default_branch").asText();
                if (id > 0 && entry.path("owner").path("id").asLong(-1) == installation.accountId()
                        && name.matches("[A-Za-z0-9-]+/[A-Za-z0-9._-]+") && !branch.isBlank()) {
                    repos.putIfAbsent(id, new RepositoryDetails(new Repository(id, name), branch));
                }
            }
            if (entries.size() < PAGE_SIZE || response.path("total_count").asLong(Long.MAX_VALUE) <= (long) page * PAGE_SIZE) {
                return List.copyOf(repos.values());
            }
        }
        throw tooLarge();
    }

    private String token(Installation installation, List<Long> ids, boolean contents) {
        var permissions = contents ? Map.of("metadata", CONTENTS_READ, "contents", CONTENTS_READ)
                : Map.of("metadata", CONTENTS_READ);
        Map<String, ?> request = ids.isEmpty() ? Map.of("permissions", permissions)
                : Map.of("permissions", permissions, "repository_ids", ids);
        try {
            var result = http.post().uri("/app/installations/{id}/access_tokens", installation.id())
                    .headers(headers -> headers.setBearerAuth(jwt())).body(request).exchange((req, res) -> read(res));
            String token = result.path("token").asText();
            var granted = result.path("permissions");
            if (token.isBlank() || granted.size() != permissions.size() || permissions.entrySet().stream()
                    .anyMatch(permission -> !permission.getValue().equals(granted.path(permission.getKey()).asText()))) {
                throw unavailable();
            }
            return token;
        } catch (RestClientException requestFailed) {
            throw unavailable();
        }
    }

    private JsonNode get(String path, String token, Object... variables) {
        try {
            return http.get().uri(path, variables).headers(headers -> headers.setBearerAuth(token))
                    .exchange((req, res) -> read(res));
        } catch (org.springframework.web.client.RestClientException requestFailed) {
            throw unavailable();
        }
    }

    private static JsonNode read(org.springframework.http.client.ClientHttpResponse response) throws IOException {
        if (!response.getStatusCode().is2xxSuccessful()) throw unavailable();
        byte[] bytes = response.getBody().readNBytes(MAX_RESPONSE + 1);
        if (bytes.length > MAX_RESPONSE) throw tooLarge();
        return JSON.readTree(bytes);
    }

    private static String decode(String source) {
        try {
            byte[] bytes = Base64.getDecoder().decode(source.replace("\n", "").replace("\r", ""));
            return StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString();
        } catch (IOException | IllegalArgumentException malformed) {
            throw unavailable();
        }
    }

    private static String sha(JsonNode value) {
        String sha = value.asText();
        if (!sha.matches("[0-9a-f]{40}")) throw unavailable();
        return sha;
    }

    private String jwt() {
        long now = Instant.now().getEpochSecond();
        String header = JWT_ENCODER.encodeToString("{\"alg\":\"RS256\",\"typ\":\"JWT\"}".getBytes(StandardCharsets.UTF_8));
        String payload = JWT_ENCODER.encodeToString(JSON.writeValueAsBytes(Map.of("iss", appId, "iat", now - 60, "exp", now + 480)));
        String input = header + "." + payload;
        try {
            var signer = Signature.getInstance("SHA256withRSA");
            signer.initSign(key);
            signer.update(input.getBytes(StandardCharsets.UTF_8));
            return input + "." + JWT_ENCODER.encodeToString(signer.sign());
        } catch (GeneralSecurityException failed) {
            throw unavailable();
        }
    }

    private static PrivateKey loadKey(String file) {
        if (file.isBlank()) return null;
        try {
            String pem = Files.readString(Path.of(file));
            byte[] der = Base64.getDecoder().decode(pem.replaceAll("-----[^-]+-----|\\s", ""));
            if (pem.contains("BEGIN RSA PRIVATE KEY")) der = wrapRsaKey(der);
            return KeyFactory.getInstance("RSA").generatePrivate(new PKCS8EncodedKeySpec(der));
        } catch (IOException | GeneralSecurityException | IllegalArgumentException failed) {
            return null;
        }
    }

    private static byte[] wrapRsaKey(byte[] key) {
        // PKCS#8 PrivateKeyInfo wraps the GitHub-generated PKCS#1 RSA key.
        byte[] algorithm = {0x02, 0x01, 0x00, 0x30, 0x0d, 0x06, 0x09, 0x2a, (byte) 0x86, 0x48,
                (byte) 0x86, (byte) 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00};
        if (key.length < 256 || key.length > 8192) throw new IllegalArgumentException();
        return ByteBuffer.allocate(key.length + algorithm.length + 8).put((byte) 0x30).put((byte) 0x82)
                .putShort((short) (key.length + algorithm.length + 4)).put(algorithm).put((byte) 0x04)
                .put((byte) 0x82).putShort((short) key.length).put(key).array();
    }

    private static ApiFailure unavailable() {
        return new ApiFailure(HttpStatus.SERVICE_UNAVAILABLE, "repositoryReview.unavailable");
    }

    private static ApiFailure missing() {
        return new ApiFailure(HttpStatus.NOT_FOUND, "repositoryReview.missing");
    }

    private static ApiFailure tooLarge() {
        return new ApiFailure(HttpStatus.UNPROCESSABLE_CONTENT, "repositoryReview.tooLarge");
    }
}
