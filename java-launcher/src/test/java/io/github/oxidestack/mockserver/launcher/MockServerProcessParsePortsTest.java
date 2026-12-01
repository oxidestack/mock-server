package io.github.oxidestack.mockserver.launcher;

import org.junit.Test;

import java.util.Arrays;
import java.util.Collections;

import static org.hamcrest.MatcherAssert.assertThat;
import static org.hamcrest.Matchers.is;

/** The {@code ports} list of a status or bind answer, read in time linear in the answer's length. */
public class MockServerProcessParsePortsTest {

    @Test
    public void readsThePortsList() {
        assertThat(MockServerProcess.parsePorts("{\n  \"ports\" : [ 1080, 1081 ]\n}"), is(Arrays.asList(1080, 1081)));
        assertThat(MockServerProcess.parsePorts("{\"ports\":[]}"), is(Collections.<Integer>emptyList()));
        assertThat(MockServerProcess.parsePorts("{}"), is(Collections.<Integer>emptyList()));
    }

    @Test(timeout = 5000)
    public void anUnterminatedListRepeatedManyTimesIsReadQuickly() {
        StringBuilder answer = new StringBuilder();
        for (int i = 0; i < 100_000; i++) {
            answer.append("\"ports\":[\\");
        }
        assertThat(MockServerProcess.parsePorts(answer.toString()), is(Collections.<Integer>emptyList()));
    }
}
