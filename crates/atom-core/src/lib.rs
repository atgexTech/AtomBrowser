//! Platform-independent types for future native Atom services.

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Tab {
    pub id: String,
    pub url: String,
    pub pinned: bool,
    pub private: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Workspace {
    pub id: String,
    pub name: String,
    pub tabs: Vec<Tab>,
    pub active_tab: Option<String>,
}

impl Workspace {
    /// Return a session snapshot without private tabs.
    pub fn session_snapshot(&self) -> Self {
        let mut snapshot = self.clone();
        snapshot.tabs.retain(|tab| !tab.private);
        if !snapshot
            .tabs
            .iter()
            .any(|tab| Some(&tab.id) == snapshot.active_tab.as_ref())
        {
            snapshot.active_tab = snapshot.tabs.first().map(|tab| tab.id.clone());
        }
        snapshot
    }

    pub fn select_tab(&mut self, id: &str) -> bool {
        if self.tabs.iter().any(|tab| tab.id == id) {
            self.active_tab = Some(id.to_owned());
            true
        } else {
            false
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn private_tabs_do_not_enter_session_snapshots() {
        let workspace = Workspace {
            id: "w".into(),
            name: "Work".into(),
            tabs: vec![
                Tab {
                    id: "a".into(),
                    url: "atom://new".into(),
                    pinned: false,
                    private: false,
                },
                Tab {
                    id: "b".into(),
                    url: "https://example.com".into(),
                    pinned: false,
                    private: true,
                },
            ],
            active_tab: Some("b".into()),
        };
        let snapshot = workspace.session_snapshot();
        assert_eq!(snapshot.tabs.len(), 1);
        assert_eq!(snapshot.active_tab.as_deref(), Some("a"));
        assert_eq!(workspace.tabs.len(), 2);
    }
}
