package smoke;

import static org.mockserver.model.HttpRequest.request;
import static org.mockserver.model.HttpResponse.response;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import org.mockserver.client.MockServerClient;
import org.mockserver.verify.VerificationTimes;

/** The smoke scenario: reset, create an expectation, send a matching request, verify it, clear it, reset. */
final class Scenario {
    private Scenario() {}

    static void run(String name, String host, int port) throws Exception {
        HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
        String path = "/smoke/" + name;
        // Not closed: MockServerClient.close() stops the server (PUT /mockserver/stop), as it does MockServer.
        MockServerClient client = new MockServerClient(host, port);
        client.reset();
        client
            .when(request().withMethod("GET").withPath(path))
            .respond(response().withStatusCode(200).withBody("world"));
        HttpResponse<String> hit = get(http, host, port, path);
        check(hit.statusCode() == 200 && "world".equals(hit.body()), "matching request: " + hit.statusCode() + " " + hit.body());
        client.verify(request().withPath(path), VerificationTimes.exactly(1));
        client.clear(request().withPath(path));
        HttpResponse<String> gone = get(http, host, port, path);
        check(!(gone.statusCode() == 200 && "world".equals(gone.body())), "cleared expectation: " + gone.statusCode());
        client.reset();
        System.out.println(name + ": ok");
    }

    private static HttpResponse<String> get(HttpClient http, String host, int port, String path) throws Exception {
        return http.send(
            HttpRequest.newBuilder(URI.create("http://" + host + ":" + port + path)).timeout(Duration.ofSeconds(10)).build(),
            HttpResponse.BodyHandlers.ofString());
    }

    private static void check(boolean ok, String what) {
        if (!ok) throw new AssertionError(what);
    }
}
