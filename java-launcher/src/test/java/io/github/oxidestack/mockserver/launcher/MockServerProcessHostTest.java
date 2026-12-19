package io.github.oxidestack.mockserver.launcher;

import org.junit.Test;

import java.util.Map;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.is;

/** The address the launcher's own requests go to: the one address {@code localBoundIP} binds, else localhost. */
public class MockServerProcessHostTest {

    @Test
    public void isLocalhostWhenTheServerListensOnEveryAddress() {
        assertThat(MockServerProcess.host(Map.of()), is("localhost"));
        assertThat(MockServerProcess.host(Map.of("localBoundIP", " ")), is("localhost"));
        assertThat(MockServerProcess.host(Map.of("localBoundIP", "0.0.0.0")), is("localhost"));
        assertThat(MockServerProcess.host(Map.of("localBoundIP", "::")), is("localhost"));
        assertThat(MockServerProcess.host(Map.of("localBoundIP", "[::]")), is("localhost"));
    }

    @Test
    public void isTheBoundAddressWhenTheServerListensOnOne() {
        assertThat(MockServerProcess.host(Map.of("localBoundIP", "192.168.1.20")), is("192.168.1.20"));
        assertThat(MockServerProcess.host(Map.of("localBoundIP", "::1")), is("::1"));
        assertThat(MockServerProcess.host(Map.of("localBoundIP", "[::1]")), is("::1"));
    }
}
