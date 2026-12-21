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

/// The form of a plural word for the count `n`: 0 is the singular, 1 the
/// plural. Indonesian has no plural forms.
fn plural_form(language: Language, n: i64) -> usize {
    match language {
        Language::English => usize::from(n != 1),
        Language::Indonesian => 0,
    }
}

/// The message `key` in the current language. `{name}` is replaced by its value
/// from `args`; `{name:one|many}` picks a form by the number in `name`, using the
/// rule of the language. An unknown key gives the key itself, and a placeholder
/// without a matching argument stays as it is.
pub fn text(key: &str, args: &[(&str, String)]) -> String {
    let language = language();
    let template = crate::messages::CATALOG
        .iter()
        .find(|(k, _)| *k == key)
        .map_or(key, |(_, texts)| texts[language as usize]);
    let mut out = String::with_capacity(template.len());
    let mut rest = template;
    while let Some(open) = rest.find('{') {
        out.push_str(&rest[..open]);
        let Some(close) = rest[open..].find('}') else { break };
        let inner = &rest[open + 1..open + close];
        rest = &rest[open + close + 1..];
        let (name, forms) = match inner.split_once(':') {
            Some((name, forms)) => (name, Some(forms)),
            None => (inner, None),
        };
        match args.iter().find(|(n, _)| *n == name) {
            Some((_, value)) => match forms {
                None => out.push_str(value),
                Some(forms) => {
                    let options: Vec<&str> = forms.split('|').collect();
                    let n = value.trim().parse().unwrap_or(0);
                    out.push_str(options[plural_form(language, n).min(options.len() - 1)]);
                }
            },
            None => out.push_str(&format!("{{{inner}}}")),
        }
    }
    out.push_str(rest);
    out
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
        template
            .split('{')
            .skip(1)
            .filter_map(|s| s.split_once('}').map(|(name, _)| name.split(':').next().unwrap_or(name)))
            .collect()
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
    fn plural_forms_follow_the_count() {
        set_language(Language::English);
        assert_eq!(msg!("csv.q_fix", count = 1), "1 point is not RTK fixed (fix type other than 4)");
        assert_eq!(msg!("csv.q_fix", count = 0), "0 points are not RTK fixed (fix type other than 4)");
        assert_eq!(msg!("csv.q_fix", count = 3), "3 points are not RTK fixed (fix type other than 4)");
        set_language(Language::Indonesian);
        assert_eq!(msg!("csv.q_fix", count = 1), "1 titik bukan RTK fixed (tipe fix selain 4)");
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
