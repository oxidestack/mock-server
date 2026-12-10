package smoke;

import org.testcontainers.mockserver.MockServerContainer;
import org.testcontainers.utility.DockerImageName;

/** Testcontainers 2.x's `org.testcontainers:testcontainers-mockserver` module starting the image MS_IMAGE. */
public final class Tc2Main {
    public static void main(String[] args) throws Exception {
        DockerImageName image = DockerImageName.parse(System.getenv("MS_IMAGE")).asCompatibleSubstituteFor("mockserver/mockserver");
        try (MockServerContainer container = new MockServerContainer(image)) {
            container.start();
            System.out.println("tc2: container started");
            Scenario.run("tc2", container.getHost(), container.getServerPort());
        }
        // The client's event-loop threads are not daemons: end the process, as the scenario has passed.
        System.exit(0);
    }
}
