//! Language of user-facing messages (errors). English by default; Indonesian
//! when the UI asks for it.
//!
//! The texts are in `messages.rs`, keyed by name; `msg!` looks one up in the
//! current language and fills its placeholders. The setting is per thread: the
//! browser runs WASM on one thread, and tests running in parallel each keep
//! their own language.

use std::cell::Cell;

/// The discriminant indexes a message's `[English, Indonesian]` pair.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Language {
    #[default]
    English = 0,
    Indonesian = 1,
}

thread_local! {
    static LANGUAGE: Cell<Language> = const { Cell::new(Language::English) };
}

impl Language {
    /// `id`, `id-ID`, `in` (old code) → Indonesian; anything else → English.
    pub fn from_code(code: &str) -> Language {
        let base = code.trim().split(['-', '_']).next().unwrap_or("").to_ascii_lowercase();
        if base == "id" || base == "in" { Language::Indonesian } else { Language::English }
    }
}

pub fn set_language(language: Language) {
    LANGUAGE.with(|l| l.set(language));
}

pub fn language() -> Language {
    LANGUAGE.with(|l| l.get())
}

/// The message `key` in the current language, with each `{name}` replaced by
/// its value from `args`. An unknown key gives the key itself.
pub fn text(key: &str, args: &[(&str, String)]) -> String {
    let template = crate::messages::CATALOG
        .iter()
        .find(|(k, _)| *k == key)
        .map_or(key, |(_, texts)| texts[language() as usize]);
    args.iter()
        .fold(template.to_string(), |s, (name, value)| s.replace(&format!("{{{name}}}"), value))
}

/// `msg!("csv.not_number", line = 4, what = "Y", value = "oops")`: the message
/// `csv.not_number` in the current language, values given by name.
#[macro_export]
macro_rules! msg {
    ($key:literal $(, $name:ident = $value:expr)* $(,)?) => {
        $crate::i18n::text($key, &[$((stringify!($name), ($value).to_string())),*])
    };
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;

    fn placeholders(template: &str) -> BTreeSet<&str> {
        template.split('{').skip(1).filter_map(|s| s.split_once('}').map(|(name, _)| name)).collect()
    }

    #[test]
    fn codes() {
        assert_eq!(Language::from_code("id"), Language::Indonesian);
        assert_eq!(Language::from_code("id-ID"), Language::Indonesian);
        assert_eq!(Language::from_code("in"), Language::Indonesian);
        assert_eq!(Language::from_code("en-us"), Language::English);
        assert_eq!(Language::from_code("pt-BR"), Language::English);
        assert_eq!(Language::from_code(""), Language::English);
    }

    #[test]
    fn messages_follow_the_language() {
        assert_eq!(msg!("csv.column_default", n = 3), "Column 3");
        set_language(Language::Indonesian);
        assert_eq!(msg!("csv.column_default", n = 3), "Kolom 3");
        set_language(Language::English);
    }

    #[test]
    fn unknown_key_gives_the_key() {
        assert_eq!(text("no.such.key", &[]), "no.such.key");
    }

    #[test]
    fn catalog_is_complete_and_consistent() {
        let mut keys = BTreeSet::new();
        for (key, [en, id]) in crate::messages::CATALOG {
            assert!(keys.insert(*key), "duplicate key {key}");
            assert!(!en.is_empty() && !id.is_empty(), "empty text for {key}");
            assert_eq!(placeholders(en), placeholders(id), "placeholders differ for {key}");
        }
    }
}
