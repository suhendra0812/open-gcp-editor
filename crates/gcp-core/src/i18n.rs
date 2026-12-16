//! Language of user-facing messages (errors). English by default; Indonesian
//! when the UI asks for it.
//!
//! The setting is per thread: the browser runs WASM on one thread, and tests
//! running in parallel each keep their own language.

use std::cell::Cell;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Language {
    #[default]
    English,
    Indonesian,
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

/// Format a message in the current language:
/// `tr!("Line {line}: empty name", "Baris {line}: nama kosong")`.
/// Both templates take the same arguments.
#[macro_export]
macro_rules! tr {
    ($en:literal, $id:literal $(, $arg:expr)* $(,)?) => {
        match $crate::i18n::language() {
            $crate::i18n::Language::Indonesian => format!($id $(, $arg)*),
            $crate::i18n::Language::English => format!($en $(, $arg)*),
        }
    };
}

#[cfg(test)]
mod tests {
    use super::*;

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
        let n = 3;
        assert_eq!(tr!("Line {n}", "Baris {n}"), "Line 3");
        set_language(Language::Indonesian);
        assert_eq!(tr!("Line {}", "Baris {}", n), "Baris 3");
        set_language(Language::English);
    }
}
