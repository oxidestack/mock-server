import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.regex.PatternSyntaxException;

/**
 * java.util.regex's answer for every case on stdin (see gen.py for the line format), one line each on stdout, in the
 * format the Rust side writes (src/matcher/java_pattern/diff.rs). Strings are UTF-16 code units in hex.
 */
public class RegexCases {
    /** charAt calls a case may make, so a catastrophic pattern ends as a timeout the same way every run. */
    static final long READS = 3_000_000;

    static final class Budget extends RuntimeException {
        Budget() {
            super(null, null, false, false);
        }
    }

    static final class Text implements CharSequence {
        final String s;
        long reads;

        Text(String s) {
            this.s = s;
        }

        public char charAt(int i) {
            if (++reads > READS) {
                throw new Budget();
            }
            return s.charAt(i);
        }

        public int length() {
            return s.length();
        }

        public CharSequence subSequence(int a, int b) {
            return s.substring(a, b);
        }

        public String toString() {
            return s;
        }
    }

    static String unhex(String h) {
        char[] c = new char[h.length() / 4];
        for (int i = 0; i < c.length; i++) {
            c[i] = (char) Integer.parseInt(h.substring(4 * i, 4 * i + 4), 16);
        }
        return new String(c);
    }

    /** Every code point of one plane but the surrogates. */
    static String plane(int n) {
        StringBuilder b = new StringBuilder();
        for (int c = n << 16; c < (n + 1) << 16; c++) {
            if (c < 0xD800 || c > 0xDFFF) {
                b.appendCodePoint(c);
            }
        }
        return b.toString();
    }

    static String hex(String s) {
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            b.append(String.format("%04x", (int) s.charAt(i)));
        }
        return b.toString();
    }

    /** A lone surrogate is written '?' by the response's UTF-8 encoder, and by the port. */
    static String encodable(String s) {
        return new String(s.getBytes(StandardCharsets.UTF_8), StandardCharsets.UTF_8);
    }

    interface Op {
        String run();
    }

    static String guard(Op op) {
        try {
            return op.run();
        } catch (Budget | StackOverflowError e) {
            return "T";
        } catch (Exception e) {
            return "X:" + e.getClass().getSimpleName() + ":" + hex(String.valueOf(e.getMessage()));
        }
    }

    public static void main(String[] args) throws Exception {
        BufferedReader in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
        PrintStream out = new PrintStream(new java.io.FileOutputStream(java.io.FileDescriptor.out), false, "UTF-8");
        for (String line; (line = in.readLine()) != null; ) {
            String[] f = line.split("\t", -1);
            int flags = Integer.parseInt(f[1]);
            String input = f[3].startsWith("@") ? plane(Integer.parseInt(f[3].substring(1))) : unhex(f[3]);
            String replacement = unhex(f[4]);
            Pattern p;
            try {
                p = Pattern.compile(unhex(f[2]), flags);
            } catch (PatternSyntaxException e) {
                out.println(f[0] + "\tE\t" + hex(e.getMessage()));
                continue;
            } catch (Throwable e) {
                out.println(f[0] + "\tC\t" + e.getClass().getSimpleName());
                continue;
            }
            String matches = guard(() -> p.matcher(new Text(input)).matches() ? "1" : "0");
            String finds = guard(() -> {
                Matcher m = p.matcher(new Text(input));
                StringBuilder b = new StringBuilder();
                while (m.find()) {
                    for (int g = 0; g <= m.groupCount(); g++) {
                        b.append(g == 0 ? "" : ",").append(m.start(g) < 0 ? "-" : m.start(g) + ":" + m.end(g));
                    }
                    b.append(';');
                }
                return b.toString();
            });
            // A plane replaced is a plane written back; the spans already say what matched.
            String replaced = input.length() > 100_000 ? "T" : guard(() -> "=" + hex(encodable(p.matcher(new Text(input)).replaceAll(replacement))));
            out.println(f[0] + "\tO\t" + matches + "\t" + finds + "\t" + replaced);
        }
        out.flush();
    }
}
