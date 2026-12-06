//! Attach protocol v1: a typed command/event contract between a shell and a
//! node that owns a session.
//!
//! The same contract backs the loopback and LAN transports; TLS and the
//! WebSocket framing are adapters, not part of the message model. Durable
//! events are forwarded as-is (`EventRecord`), transient model deltas as
//! `ModelStreamEvent`, and every command answers with a typed outcome.

use serde::{Deserialize, Serialize};

use phi_contracts::stream::ModelStreamEvent;
use phi_domain::view::SessionSummary;
use phi_kernel::event_bus::EventRecord;
use phi_node::{Bootstrap, SessionDetail};

/// Wire protocol version. Both sides reject a mismatch instead of guessing.
pub const PROTOCOL_VERSION: u32 = 1;

/// Commands carry a client-chosen expiry. The default keeps a queued approval
/// or cancel from taking effect long after the user made the decision.
pub const DEFAULT_COMMAND_TTL_SECS: i64 = 120;

/// How long a command id remains deduplicated across restarts.
pub const COMMAND_RETENTION_SECS: i64 = 7 * 24 * 60 * 60;

/// Upper bound on remembered command ids; old entries are pruned first.
pub const COMMAND_LOG_LIMIT: usize = 2000;

/// Stable machine-readable error codes. The message beside a code is for
/// humans and may be localized.
pub mod error_code {
    pub const UNAUTHORIZED: &str = "unauthorized";
    pub const PROTOCOL_VERSION: &str = "protocol_version";
    pub const BAD_REQUEST: &str = "bad_request";
    pub const VIEW_ONLY: &str = "view_only";
    pub const COMMAND_EXPIRED: &str = "command_expired";
    pub const COMMAND_CONFLICT: &str = "command_conflict";
    pub const UNKNOWN_SESSION: &str = "unknown_session";
    pub const COMMAND_FAILED: &str = "command_failed";
    pub const INTERNAL: &str = "internal";
}

/// What a paired device may do. `view` is a read-only attachment; `control`
/// may also send messages, cancel runs and resolve approvals.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PeerRole {
    Control,
    View,
}

impl PeerRole {
    pub fn parse(value: &str) -> Option<Self> {
        match value.trim().to_ascii_lowercase().as_str() {
            "control" => Some(Self::Control),
            "view" => Some(Self::View),
            _ => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Control => "control",
            Self::View => "view",
        }
    }
}

/// One frame the node sends to an attached shell.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum ServerFrame {
    /// First frame of every connection: a fresh nonce the client signs.
    Challenge {
        protocol_version: u32,
        node_id: String,
        nonce: String,
    },
    /// Authentication succeeded. The signature covers
    /// [`welcome_signing_message`] with the same nonce; the client verifies
    /// it against the server key pinned during pairing.
    Welcome {
        protocol_version: u32,
        node_id: String,
        server_public_key: String,
        device_id: String,
        role: PeerRole,
        signature: String,
    },
    /// Result of a command, matched by `command_id`. A duplicate command id
    /// returns the stored result instead of executing again. `code` is one of
    /// [`error_code`] when the result failed.
    CommandResult {
        command_id: String,
        ok: bool,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        outcome: Option<CommandOutcome>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        code: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        error: Option<String>,
    },
    /// A durable domain event. `record.seq` is the resume cursor.
    Event { record: EventRecord },
    /// A transient model delta; never journaled.
    Stream { event: ModelStreamEvent },
    /// Application-level liveness answer. The WS Ping/Pong pair is also
    /// answered.
    Pong,
    /// A protocol-level failure that ends the connection unless a client can
    /// recover by reconnecting.
    Error { code: String, message: String },
}

/// One frame a shell sends to the node.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum ClientFrame {
    /// Authentication response to [`ServerFrame::Challenge`]. The signature
    /// covers [`hello_signing_message`]. `pairing` is present only on the
    /// first connection, when the device redeems a pairing link.
    Hello {
        protocol_version: u32,
        client_name: String,
        platform: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        app_version: Option<String>,
        public_key: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        pairing: Option<PairingProof>,
        signature: String,
    },
    /// A command. `expires_at` is RFC 3339; an expired command is rejected
    /// instead of executed late.
    Command {
        command_id: String,
        expires_at: String,
        command: Command,
    },
}

/// The single-use pairing secret carried inside a connection link.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairingProof {
    pub pairing_id: String,
    pub secret: String,
}

/// Commands a shell may send. Mutating commands require the `control` role.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Command {
    Ping,
    Bootstrap,
    SessionList,
    SessionGet {
        session_id: String,
    },
    SessionCreate {
        #[serde(default)]
        title: Option<String>,
    },
    SessionRename {
        session_id: String,
        title: String,
    },
    SessionDelete {
        session_id: String,
    },
    /// Replay durable events for the session after `cursor`, then keep
    /// streaming live ones. `cursor` is the last `seq` the shell already has.
    SessionSubscribe {
        session_id: String,
        #[serde(default)]
        cursor: u64,
    },
    SessionUnsubscribe {
        session_id: String,
    },
    MessageSend {
        session_id: String,
        text: String,
        #[serde(default)]
        provider_id: Option<String>,
        #[serde(default)]
        model: Option<String>,
        #[serde(default)]
        thinking: Option<String>,
        #[serde(default)]
        attachment_ids: Vec<String>,
    },
    RunCancel {
        run_id: String,
    },
    ApprovalResolve {
        approval_id: String,
        approved: bool,
        #[serde(default)]
        note: Option<String>,
    },
    DevicesList,
    DeviceRevoke {
        device_id: String,
    },
    /// List pending pairing sessions. Read-only; the invites themselves are
    /// minted on the node machine.
    PairingsList,
    PairingCancel {
        pairing_id: String,
    },
}

impl Command {
    /// Whether the command can change node state. View-only devices may only
    /// run commands for which this returns false.
    pub fn is_mutation(&self) -> bool {
        match self {
            Self::Ping
            | Self::Bootstrap
            | Self::SessionList
            | Self::SessionGet { .. }
            | Self::SessionSubscribe { .. }
            | Self::SessionUnsubscribe { .. }
            | Self::DevicesList
            | Self::PairingsList => false,
            Self::SessionCreate { .. }
            | Self::SessionRename { .. }
            | Self::SessionDelete { .. }
            | Self::MessageSend { .. }
            | Self::RunCancel { .. }
            | Self::ApprovalResolve { .. }
            | Self::DeviceRevoke { .. }
            | Self::PairingCancel { .. } => true,
        }
    }

    pub fn name(&self) -> &'static str {
        match self {
            Self::Ping => "ping",
            Self::Bootstrap => "bootstrap",
            Self::SessionList => "session.list",
            Self::SessionGet { .. } => "session.get",
            Self::SessionCreate { .. } => "session.create",
            Self::SessionRename { .. } => "session.rename",
            Self::SessionDelete { .. } => "session.delete",
            Self::SessionSubscribe { .. } => "session.subscribe",
            Self::SessionUnsubscribe { .. } => "session.unsubscribe",
            Self::MessageSend { .. } => "message.send",
            Self::RunCancel { .. } => "run.cancel",
            Self::ApprovalResolve { .. } => "approval.resolve",
            Self::DevicesList => "device.list",
            Self::DeviceRevoke { .. } => "device.revoke",
            Self::PairingsList => "pairing.list",
            Self::PairingCancel { .. } => "pairing.cancel",
        }
    }
}

/// Typed result of a command.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum CommandOutcome {
    Pong,
    Bootstrap { bootstrap: Bootstrap },
    SessionList { sessions: Vec<SessionSummary> },
    SessionGet { detail: SessionDetail },
    SessionCreated { session: SessionSummary },
    SessionRenamed,
    SessionDeleted { deleted: bool },
    Subscribed { session_id: String, cursor: u64 },
    Unsubscribed { session_id: String },
    MessageSent { run_id: String },
    RunCancelled { cancelled: bool },
    ApprovalResolved,
    Devices { devices: Vec<DeviceInfo> },
    DeviceRevoked { revoked: bool },
    Pairings { pairings: Vec<PairingInfo> },
    PairingCancelled { cancelled: bool },
}

/// A paired device as shown to operators. The public key is represented by a
/// short fingerprint; the full key never needs to leave the node.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceInfo {
    pub id: String,
    pub name: String,
    pub platform: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub app_version: Option<String>,
    pub role: PeerRole,
    pub fingerprint: String,
    pub created_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_seen_at: Option<String>,
    /// Whether a live attach connection currently exists.
    pub online: bool,
}

/// A pending, still redeemable pairing session.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairingInfo {
    pub id: String,
    pub label: String,
    pub role: PeerRole,
    pub fingerprint: String,
    pub created_at: String,
    pub expires_at: String,
}

/// Data signed by the device key in `Hello`. Binding the protocol version and
/// the client key into the message keeps a signature from being replayed for
/// another key or protocol.
pub fn hello_signing_message(protocol_version: u32, nonce: &str, public_key: &str) -> Vec<u8> {
    format!("phi-attach/hello/{protocol_version}\n{nonce}\n{public_key}").into_bytes()
}

/// Data signed by the node key in `Welcome`.
pub fn welcome_signing_message(
    protocol_version: u32,
    nonce: &str,
    client_public_key: &str,
) -> Vec<u8> {
    format!("phi-attach/welcome/{protocol_version}\n{nonce}\n{client_public_key}").into_bytes()
}
