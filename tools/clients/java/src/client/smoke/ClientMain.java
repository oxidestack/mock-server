package smoke;

/** The Java client against the server MS_HOST:MS_PORT. */
public final class ClientMain {
    public static void main(String[] args) throws Exception {
        String host = System.getenv().getOrDefault("MS_HOST", "localhost");
        int port = Integer.parseInt(System.getenv().getOrDefault("MS_PORT", "1080"));
        Scenario.run("java-client", host, port);
    }
}
