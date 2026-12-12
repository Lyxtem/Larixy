// SPDX-License-Identifier: AGPL-3.0-or-later

use larixy_markdown_parser::{EmojiContext, MarkdownParser, ParserFlags};
use serde_json::{Value, json};

fn parse(input: &str) -> Value {
    let mut parser = MarkdownParser::new(ParserFlags::ALL, EmojiContext::parse(""));
    json!(parser.parse(input).expect("parse succeeds"))
}

#[test]
fn app_protocol_settings_link_autolinks() {
    let nodes = parse("larixy://settings/user?tab=creator");
    assert_eq!(nodes[0]["type"], "Link");
    assert_eq!(nodes[0]["url"], "larixy://settings/user?tab=creator");
}

#[test]
fn app_protocol_link_autolinks_mid_sentence() {
    let nodes = parse("mira larixy://settings/user?tab=privacy_safety porfa");
    let types: Vec<&str> = nodes
        .as_array()
        .expect("node list")
        .iter()
        .filter_map(|node| node["type"].as_str())
        .collect();
    assert!(types.contains(&"Link"), "expected a Link node in {nodes}");
}
