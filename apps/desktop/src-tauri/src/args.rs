//! The app's launch arguments: `--data-dir <path>` (as `aa --data-dir`) and `--engagement <id>`
//! (open that engagement first, as `aa tui --engagement`). Anything else is ignored, so a desktop
//! environment's extra arguments cannot change what the app does.

/// What the app was launched with.
#[derive(Debug, Default, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchArgs {
    pub data_dir: Option<String>,
    pub engagement: Option<String>,
}

/// An engagement id as `aa` makes them: a UUID, so nothing else reaches the sidecar.
fn is_engagement_id(text: &str) -> bool {
    text.len() == 36
        && text.chars().enumerate().all(|(i, c)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                c == '-'
            } else {
                c.is_ascii_hexdigit()
            }
        })
}

/// Reads the launch arguments (without the program name), in `--flag value` or `--flag=value` form.
pub fn parse<I: IntoIterator<Item = String>>(args: I) -> LaunchArgs {
    let mut out = LaunchArgs::default();
    let mut iter = args.into_iter();
    while let Some(arg) = iter.next() {
        let (flag, inline) = match arg.split_once('=') {
            Some((flag, value)) => (flag.to_string(), Some(value.to_string())),
            None => (arg, None),
        };
        let value = match flag.as_str() {
            "--data-dir" | "--engagement" => inline.or_else(|| iter.next()),
            _ => continue,
        };
        match (flag.as_str(), value) {
            ("--data-dir", Some(path)) if !path.is_empty() && !path.contains('\0') => {
                out.data_dir = Some(path)
            }
            ("--engagement", Some(id)) if is_engagement_id(&id) => out.engagement = Some(id),
            _ => {}
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn reads_both_forms_and_ignores_the_rest() {
        let parsed = parse(args(&[
            "-psn_0_1",
            "--data-dir",
            "/tmp/aa data",
            "--engagement=01a296a5-65be-77f4-8108-b822e0599c1d",
        ]));
        assert_eq!(parsed.data_dir.as_deref(), Some("/tmp/aa data"));
        assert_eq!(
            parsed.engagement.as_deref(),
            Some("01a296a5-65be-77f4-8108-b822e0599c1d")
        );
    }

    #[test]
    fn refuses_an_engagement_that_is_not_an_id() {
        let parsed = parse(args(&["--engagement", "../../etc", "--data-dir="]));
        assert_eq!(parsed, LaunchArgs::default());
    }
}
