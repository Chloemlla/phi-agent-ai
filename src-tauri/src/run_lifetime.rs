//! Shell-only run lifetime classification; shared by Android and host tests.
pub fn transition(payload: &serde_json::Value) -> Option<(&str, bool)> {
    let active = match payload.get("type")?.as_str()? {
        "RunScheduled" => true,
        "RunSucceeded"
        | "RunFailed"
        | "RunAborted"
        | "RunAwaitingReconciliation"
        | "RunInterrupted" => false,
        _ => return None,
    };
    Some((payload.get("runId")?.as_str()?, active))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn all_terminal_events_release_work_but_waiting_does_not() {
        assert_eq!(
            transition(&json!({"type": "RunScheduled", "runId": "a"})),
            Some(("a", true))
        );
        for kind in [
            "RunSucceeded",
            "RunFailed",
            "RunAborted",
            "RunAwaitingReconciliation",
            "RunInterrupted",
        ] {
            assert_eq!(
                transition(&json!({"type": kind, "runId": "a"})),
                Some(("a", false))
            );
        }
        for kind in ["RunWaitingApproval", "ModelCallReturned", "MessageAppended"] {
            assert_eq!(transition(&json!({"type": kind, "runId": "a"})), None);
        }
        assert_eq!(transition(&json!({"type": "RunScheduled"})), None);
    }
}
