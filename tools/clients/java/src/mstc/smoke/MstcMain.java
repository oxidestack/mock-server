package smoke;

import org.mockserver.testcontainers.MockServerContainer;
import org.testcontainers.utility.DockerImageName;

/** MockServer's own `org.mock-server:mockserver-testcontainers` module starting the image MS_IMAGE. */
public final class MstcMain {
    public static void main(String[] args) throws Exception {
        DockerImageName image = DockerImageName.parse(System.getenv("MS_IMAGE")).asCompatibleSubstituteFor("mockserver/mockserver");
        try (MockServerContainer container = new MockServerContainer(image)) {
            container.start();
            System.out.println("mstc: container started");
            Scenario.run("mstc", container.getHost(), container.getServerPort());
            // The module's own client, bound to the container.
            container.getClient().reset();
        }
        // The client's event-loop threads are not daemons: end the process, as the scenario has passed.
        System.exit(0);
    }
}
