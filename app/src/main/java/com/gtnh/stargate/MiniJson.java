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
        return miniJson.readValue();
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
            return null;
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
        if (cCharAt == 't') {
            this.pos += 4;
            return Boolean.TRUE;
        }
        if (cCharAt == 'f') {
            this.pos += 5;
            return Boolean.FALSE;
        }
        if (cCharAt == 'n') {
            this.pos += 4;
            return null;
        }
        return readNumber();
    }

    private Map<String, Object> readObject() {
        LinkedHashMap linkedHashMap = new LinkedHashMap();
        this.pos++;
        skipWs();
        if (this.pos < this.s.length() && this.s.charAt(this.pos) == '}') {
            this.pos++;
            return linkedHashMap;
        }
        while (this.pos < this.s.length()) {
            skipWs();
            String string = readString();
            skipWs();
            if (this.pos < this.s.length() && this.s.charAt(this.pos) == ':') {
                this.pos++;
            }
            linkedHashMap.put(string, readValue());
            skipWs();
            if (this.pos >= this.s.length() || this.s.charAt(this.pos) != ',') {
                if (this.pos < this.s.length() && this.s.charAt(this.pos) == '}') {
                    this.pos++;
                }
                return linkedHashMap;
            }
            this.pos++;
        }
        return linkedHashMap;
    }

    private List<Object> readArray() {
        ArrayList arrayList = new ArrayList();
        this.pos++;
        skipWs();
        if (this.pos < this.s.length() && this.s.charAt(this.pos) == ']') {
            this.pos++;
            return arrayList;
        }
        while (this.pos < this.s.length()) {
            arrayList.add(readValue());
            skipWs();
            if (this.pos >= this.s.length() || this.s.charAt(this.pos) != ',') {
                if (this.pos < this.s.length() && this.s.charAt(this.pos) == ']') {
                    this.pos++;
                }
                return arrayList;
            }
            this.pos++;
        }
        return arrayList;
    }

    private String readString() {
        int i;
        this.pos++;
        StringBuilder sb = new StringBuilder();
        int length = this.s.length();
        while (true) {
            int i2 = this.pos;
            if (i2 >= length) {
                break;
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
            return Double.valueOf(Double.parseDouble(strSubstring));
        }
        try {
            long j = Long.parseLong(strSubstring);
            if (j >= -2147483648L && j <= 2147483647L) {
                return Integer.valueOf((int) j);
            }
            return Long.valueOf(j);
        } catch (NumberFormatException unused) {
            return Double.valueOf(Double.parseDouble(strSubstring));
        }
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
