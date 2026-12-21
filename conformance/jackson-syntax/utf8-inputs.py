import sys
# 26 bad sequences x 7 contexts = 182
seqs = [
 ("trunc2", "c3"), ("c3_ascii_a", "c3 61"), ("c3_paren", "c3 28"), ("c3_lead", "c3 c3"),
 ("overlong_c0_80", "c0 80"), ("overlong_c1_bf", "c1 bf"), ("stray_cont", "80"), ("ff", "ff"),
 ("trunc3_1", "e2"), ("trunc3_2", "e2 82"), ("e2_82_paren", "e2 82 28"), ("e2_paren_ac", "e2 28 a1"),
 ("overlong3_e0_80_80", "e0 80 80"), ("overlong3_e0_9f_bf", "e0 9f bf"), ("surr_ed_a0_80", "ed a0 80"),
 ("surr_ed_bf_bf", "ed bf bf"), ("trunc4_1", "f0"), ("trunc4_2", "f0 9f"), ("trunc4_3", "f0 9f 98"),
 ("f0_9f_98_paren", "f0 9f 98 28"), ("overlong4_f0_80_80_80", "f0 80 80 80"), ("overlong4_f0_8f_bf_bf", "f0 8f bf bf"),
 ("beyond_f4_90", "f4 90 80 80"), ("lead_f5", "f5 80 80 80"), ("lead_f8", "f8 88 80 80 80"), ("f7_bf", "f7 bf bf bf"),
]
assert len(seqs) == 26
def b(h): return bytes.fromhex(h.replace(" ", ""))
ctx = [
 ("name_q", lambda x: b'{"' + x + b'":1}'),
 ("name_more", lambda x: b'{"' + x + b'ab":1}'),
 ("val_q", lambda x: b'{"a":"' + x + b'"}'),
 ("val_more", lambda x: b'{"a":"' + x + b'ab"}'),
 ("val_eof", lambda x: b'{"a":"' + x),
 ("name_eof", lambda x: b'{"' + x),
 ("esc", lambda x: b'{"a":"\\' + x + b'"}'),
]
cases = []
for sn, sh in seqs:
    for cn, f in ctx:
        cases.append((f"u_{sn}_{cn}", f(b(sh))))
assert len(cases) == 182
extra = [
 ("x_valid_2byte_name", b'{"\xc3\xa9":1}'), ("x_valid_4byte_value", b'{"a":"\xf4\x8f\xbf\xbf"}'),
 ("x_valid_3byte_edge_ed", b'{"a":"\xed\x9f\xbf"}'),
 ("x_unquoted_name_c3_28", b'{\xc3(:1}'), ("x_unquoted_name_e2_82_28", b'{ab\xe2\x82(:1}'),
 ("x_apos_name_c3_28", b"{'\xc3(':1}"), ("x_apos_value_e0_80_80", b"{'a':'\xe0\x80\x80'}"),
 ("x_comment_c3_28", b'{/*\xc3(*/"a":1}'), ("x_comment_c0", b'{/*\xc0\x80*/"a":1}'), ("x_line_comment_e0_80", b'{//\xe0\x80\x80\n"a":1}'),
 ("x_root_val_c3_28", b'\xc3('), ("x_root_val_c0_80", b'\xc0\x80'), ("x_root_val_f4_90", b'\xf4\x90\x80\x80'),
 ("x_root_val_e2_82_ac", b'\xe2\x82\xac'), ("x_root_val_ed_a0_80", b'\xed\xa0\x80'),
 ("x_array_val_c3_28", b'["\xc3("]'), ("x_array_elem_c3", b'[\xc3\xa9]'),
 ("x_unicode_escape_then_bad", b'{"a":"\\u00e9\xc3("}'),
 ("x_name_long_16_then_bad", b'{"abcdefghijklmnop\xc3(":1}'), ("x_name_long_16_overlong", b'{"abcdefghijklmnop\xc0\x80":1}'),
 ("x_name_ff_pad_collision", b'{"a":1,"\xff":2}'), ("x_name_ff_after_ascii", b'{"a\xff":1}'),
 ("x_unq_name_eacute", b'{\xc3\xa9:1}'), ("x_unq_name_a_eacute", b'{a\xc3\xa9:1}'), ("x_unq_name_euro", b'{\xe2\x82\xac:1}'),
 ("x_unq_name_nbsp", b'{\xc2\xa0:1}'), ("x_unq_name_a_nbsp", b'{a\xc2\xa0:1}'), ("x_unq_name_emoji", b'{\xf0\x9f\x98\x80:1}'),
 ("x_unq_name_ab_eacute_copy", b'{ab\xc3\xa9\xc2\xa9:1}'), ("x_unq_name_ff", b'{\xff:1}'), ("x_unq_name_a_ff", b'{a\xff:1}'),
 ("x_unq_name_after_quoted_same", b'{"\xc2\xa0":1,\xc2\xa0:2}'), ("x_unq_name_c0_80", b'{\xc0\x80:1}'),
 ("x_val_emoji_unexpected", b'{"a":\xf0\x9f\x98\x80}'), ("x_val_f4_90_unexpected", b'{"a":\xf4\x90\x80\x80}'),
 ("x_val_eacute_unexpected", b'{"a":\xc3\xa9}'), ("x_val_euro_unexpected", b'[\xe2\x82\xac]'),
 ("x_hex_escape_eacute", b'{"a":"\\u00\xc3\xa9"}'), ("x_hex_escape_emoji", b'{"a":"\\u00\xf0\x9f\x98\x80"}'), ("x_hex_escape_ff", b'{"a":"\\u00\xff0"}'),
 ("x_esc_valid_eacute", b'{"a":"\\\xc3\xa9"}'), ("x_esc_valid_euro", b'{"a":"\\\xe2\x82\xac"}'), ("x_esc_valid_emoji", b'{"a":"\\\xf0\x9f\x98\x80"}'),
 ("x_esc_surrogate", b'{"a":"\\\xed\xa0\x80"}'), ("x_esc_overlong_e0_80_80", b'{"a":"\\\xe0\x80\x80"}'), ("x_esc_overlong_e0_9f", b'{"a":"\\\xe0\x9f\xbf"}'),
 ("x_esc_overlong_f0_8f", b'{"a":"\\\xf0\x8f\xbf\xbf"}'), ("x_esc_f5", b'{"a":"\\\xf5\x80\x80\x80"}'), ("x_esc_beyond", b'{"a":"\\\xf4\x90\x80\x80"}'),
 ("x_name_esc_bad_utf8", b'{"\\n\xc3(":1}'), ("x_name_esc_then_ff", b'{"a\\n\xff":1}'),
 ("x_val_ed_a0_ok_after", b'{"a":"\xed\xa0\x80"}'), ("x_val_e0_a0_80_ok", b'{"a":"\xe0\xa0\x80"}'), ("x_val_f0_90_ok", b'{"a":"\xf0\x90\x80\x80"}'),
 ("x_name_pad_ff_last_quad", b'{"abcd\xff":1}'), ("x_name_pad_ff_after_bad", b'{"\xc3(ab\xffcd":1}'), ("x_name_ff_4th", b'{"abc\xff":1}'),
 ("y_eof_arr_c3", b'[\xc3'), ("y_eof_arr_e2_82", b'[\xe2\x82'), ("y_eof_val_c3", b'{"a":\xc3'), ("y_eof_root_c3", b'\xc3'), ("y_eof_obj_c3", b'{\xc3'),
 ("y_eof_arr_f0_9f_98", b'[1,\xf0\x9f\x98'), ("y_tru_c3_eof", b'[tru\xc3'), ("y_true_c3_eof", b'[true\xc3'), ("y_true_eacute", b'[true\xc3\xa9]'), ("y_true_c3_paren", b'[true\xc3(]'),
 ("y_tru_eacute", b'[tru\xc3\xa9]'), ("y_abc_c3_paren", b'[abc\xc3(]'), ("y_abc_eacute_copy", b'[abc\xc3\xa9\xc2\xa9]'), ("y_abc_eacute_close", b'[abc\xc3\xa9]'),
 ("y_null_eacute_obj", b'{"a":null\xc3\xa9}'), ("y_true_nbsp", b'{"a":true\xc2\xa0}'), ("y_false_emoji", b'{"a":false\xf0\x9f\x98\x80}'),
 ("y_arr_comma_eacute", b'[1\xc3\xa9]'), ("y_obj_colon_eacute", b'{"a"\xc3\xa9:1}'), ("y_obj_comma_eacute", b'{"a":1\xc3\xa9}'), ("y_obj_name_eacute_after_comma", b'{"a":1,\xc3\xa9:2}'),
 ("y_arr_after_comma_eacute", b'[1,\xc3\xa9]'), ("y_minus_eacute", b'{"a":-\xc3\xa9}'), ("y_dot_eacute", b'{"a":1.\xc3\xa9}'), ("y_exp_eacute", b'{"a":1e\xc3\xa9}'),
 ("y_name_then_eacute", b'{"a" \xc3\xa9}'), ("y_root_str_then_eacute", b'"x"\xc3\xa9'), ("y_obj_then_eacute", b'{"a":"x"}\xc3\xa9'), ("y_obj_then_c3_paren", b'{"a":"x"}\xc3('),
 ("y_obj_then_emoji", b'{"a":"x"} \xf0\x9f\x98\x80'), ("y_root_open_brace_emoji", b'{\xf0\x9f\x98\x80:1}'), ("y_val_c3_a9_then_x", b'{"a":\xc3\xa9x}'),
 ("y_val_token_bad_cont", b'{"a":abc\xe2\x82(}'), ("y_val_token_emoji_part", b'{"a":ab\xf0\x9f\x98\x80}'), ("y_val_start_f5", b'{"a":\xf5\x80\x80\x80}'), ("y_val_start_f8", b'{"a":\xf8\x80\x80\x80\x80}'),
 ("y_val_start_80", b'{"a":\x80}'), ("y_val_start_ff", b'[\xff]'), ("y_val_start_c3_80_ok", b'[\xc3\x80]'), ("y_val_start_f0_80", b'[\xf0\x80\x80\x80]'),
 ("z_name_esc_valid", b'{"\\u00e9":1}'), ("z_name_esc_pair", b'{"\\ud83d\\ude00":1}'), ("z_name_esc_lone_hi", b'{"\\ud83d":1}'), ("z_name_esc_lone_lo", b'{"\\ude00":1}'),
 ("z_name_esc_hi_ascii", b'{"\\ud83d\\u0041":1}'), ("z_name_esc_n_then_raw_bad", b'{"a\\nb\xc3(":1}'), ("z_name_esc_bad_escape", b'{"\\q":1}'), ("z_name_ctrl", b'{"a\x01":1}'),
 ("z_val_esc_pair_ok", b'{"a":"\\ud83d\\ude00"}'), ("z_name_esc_eacute_dup", b'{"\xc3\xa9":1,"\\u00e9":2}'),
 ("y_root_num_eacute", b'1\xc3\xa9'), ("y_root_num_c3_paren", b'1\xc3('), ("y_root_num_ascii", b'1x'),
 ("x_name_two_bad", b'{"\xc3(\xc3(":1}'), ("x_name_dup_valid_then_overlong", b'{"\xc3\xa9":1,"\xc3\xa9":2,"\xc1\xa9":3}'),
]
with open(sys.argv[1], "w") as f:
    for n, bs in cases + extra:
        f.write(f"{n} {bs.hex()}\n")
print(len(cases), len(extra))
