package com.gtnh.stargate;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/* loaded from: classes.dex */
public final class MiniJson {
    private int pos = 0;
    private final String s;

    private MiniJson(String str) {
        this.s = str;
    }

    public static Object parse(String str) {
        if (str == null || str.isEmpty()) {
            return null;
        }
        MiniJson miniJson = new MiniJson(str);
        miniJson.skipWs();
        Object result = miniJson.readValue();
        miniJson.skipWs();
        if (miniJson.pos != str.length()) throw new IllegalArgumentException("Trailing JSON content");
        return result;
    }

    private void skipWs() {
        int length = this.s.length();
        while (true) {
            int i = this.pos;
            if (i >= length) {
                return;
            }
            char cCharAt = this.s.charAt(i);
            if (cCharAt != ' ' && cCharAt != '\n' && cCharAt != '\r' && cCharAt != '\t') {
                return;
            } else {
                this.pos++;
            }
        }
    }

    private Object readValue() {
        skipWs();
        if (this.pos >= this.s.length()) {
            throw new IllegalArgumentException("Missing JSON value");
        }
        char cCharAt = this.s.charAt(this.pos);
        if (cCharAt == '{') {
            return readObject();
        }
        if (cCharAt == '[') {
            return readArray();
        }
        if (cCharAt == '\"') {
            return readString();
        }
        if (s.startsWith("true", pos)) {
            this.pos += 4;
            return Boolean.TRUE;
        }
        if (s.startsWith("false", pos)) {
            this.pos += 5;
            return Boolean.FALSE;
        }
        if (s.startsWith("null", pos)) {
            this.pos += 4;
            return null;
        }
        return readNumber();
    }

    private boolean take(char expected) {
        skipWs();
        if (pos >= s.length() || s.charAt(pos) != expected) return false;
        pos++;
        return true;
    }

    private Map<String, Object> readObject() {
        Map<String,Object> map = new LinkedHashMap<>();
        pos++;
        if (take('}')) return map;
        do {
            skipWs();
            if (pos == s.length() || s.charAt(pos) != '"') throw new IllegalArgumentException("Missing key");
            String key = readString();
            if (!take(':')) throw new IllegalArgumentException("Missing colon");
            map.put(key, readValue());
        } while (take(','));
        if (!take('}')) throw new IllegalArgumentException("Unclosed object");
        return map;
    }

    private List<Object> readArray() {
        List<Object> list = new ArrayList<>();
        pos++;
        if (take(']')) return list;
        do {
            list.add(readValue());
        } while (take(','));
        if (!take(']')) throw new IllegalArgumentException("Unclosed array");
        return list;
    }

    private String readString() {
        int i;
        this.pos++;
        StringBuilder sb = new StringBuilder();
        int length = this.s.length();
        while (true) {
            int i2 = this.pos;
            if (i2 >= length) {
                throw new IllegalArgumentException("Unclosed string");
            }
            String str = this.s;
            this.pos = i2 + 1;
            char cCharAt = str.charAt(i2);
            if (cCharAt == '\"') {
                break;
            }
            if (cCharAt == '\\' && (i = this.pos) < length) {
                String str2 = this.s;
                this.pos = i + 1;
                char cCharAt2 = str2.charAt(i);
                if (cCharAt2 == '\"') {
                    sb.append('\"');
                } else if (cCharAt2 == '/') {
                    sb.append('/');
                } else if (cCharAt2 == '\\') {
                    sb.append('\\');
                } else if (cCharAt2 == 'n') {
                    sb.append('\n');
                } else if (cCharAt2 == 'r') {
                    sb.append('\r');
                } else if (cCharAt2 == 't') {
                    sb.append('\t');
                } else if (cCharAt2 == 'u') {
                    int i3 = this.pos;
                    if (i3 + 4 <= length) {
                        sb.append((char) Integer.parseInt(this.s.substring(i3, i3 + 4), 16));
                        this.pos += 4;
                    }
                } else {
                    sb.append(cCharAt2);
                }
            } else {
                sb.append(cCharAt);
            }
        }
        return sb.toString();
    }

    private Number readNumber() throws NumberFormatException {
        char cCharAt;
        int i = this.pos;
        int length = this.s.length();
        while (true) {
            int i2 = this.pos;
            if (i2 >= length || !(((cCharAt = this.s.charAt(i2)) >= '0' && cCharAt <= '9') || cCharAt == '-' || cCharAt == '+' || cCharAt == '.' || cCharAt == 'e' || cCharAt == 'E')) {
                break;
            }
            this.pos++;
        }
        String strSubstring = this.s.substring(i, this.pos);
        if (strSubstring.indexOf(46) >= 0 || strSubstring.indexOf(101) >= 0 || strSubstring.indexOf(69) >= 0) {
            return finiteNumber(strSubstring);
        }
        try {
            long j = Long.parseLong(strSubstring);
            if (j >= -2147483648L && j <= 2147483647L) {
                return Integer.valueOf((int) j);
            }
            return Long.valueOf(j);
        } catch (NumberFormatException unused) {
            return finiteNumber(strSubstring);
        }
    }

    private static double finiteNumber(String value) {
        double number = Double.parseDouble(value);
        if (!Double.isFinite(number)) throw new NumberFormatException("Non-finite number");
        return number;
    }

    public static String escape(String str) {
        if (str == null) {
            return "";
        }
        StringBuilder sb = new StringBuilder(str.length() + 8);
        for (int i = 0; i < str.length(); i++) {
            char cCharAt = str.charAt(i);
            if (cCharAt == '\t') {
                sb.append("\\t");
            } else if (cCharAt == '\n') {
                sb.append("\\n");
            } else if (cCharAt == '\r') {
                sb.append("\\r");
            } else if (cCharAt == '\"') {
                sb.append("\\\"");
            } else if (cCharAt == '\\') {
                sb.append("\\\\");
            } else if (cCharAt < ' ') {
                sb.append(String.format("\\u%04x", Integer.valueOf(cCharAt)));
            } else {
                sb.append(cCharAt);
            }
        }
        return sb.toString();
    }

    public static Map<String, Object> asMap(Object obj) {
        return obj instanceof Map ? (Map) obj : Collections.emptyMap();
    }

    public static List<Object> asList(Object obj) {
        return obj instanceof List ? (List) obj : Collections.emptyList();
    }

    public static int asInt(Object obj, int i) {
        return obj instanceof Number ? ((Number) obj).intValue() : i;
    }

    public static long asLong(Object obj, long j) {
        return obj instanceof Number ? ((Number) obj).longValue() : j;
    }

    public static double asDouble(Object obj, double d) {
        return obj instanceof Number ? ((Number) obj).doubleValue() : d;
    }

    public static boolean asBool(Object obj, boolean z) {
        return obj instanceof Boolean ? ((Boolean) obj).booleanValue() : z;
    }

    public static String asStr(Object obj, String str) {
        return obj instanceof String ? (String) obj : str;
    }
}
