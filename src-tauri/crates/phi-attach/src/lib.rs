//! Attach: a shell attaches to a node that owns a session.
//!
//! This crate implements the v1 attach transport and pairing model:
//!
//! - every connection is TLS with a pinned, self-signed node certificate;
//! - a device is an Ed25519 key, paired once through a single-use, expiring
//!   connection link, and authenticated on every later connection by signing
//!   a fresh nonce;
//! - commands are idempotent (`commandId`), expire (`expiresAt`) and are
//!   scoped to a role (`control` or `view`);
//! - durable events replay from a cursor and then stream live, while model
//!   deltas are transient.
//!
//! The node reuses the same `phi_node::Node` as the desktop and headless
//! shells. `AttachHub` is the event sink that fans journal events and model
//! deltas out to connected shells.

pub mod client;
pub mod hub;
pub mod identity;
pub mod invite;
pub mod protocol;
pub mod server;
pub mod store;
pub mod tls;
pub mod token;

pub use client::{AttachConnection, AttachError, ClientStore, PairedServer, pair};
pub use hub::AttachHub;
pub use invite::{InviteLink, request_invite};
pub use protocol::{
    ClientFrame, Command, CommandOutcome, DeviceInfo, PROTOCOL_VERSION, PairingInfo, PeerRole,
    ServerFrame,
};
pub use server::{ATTACH_PATH, AttachServer, AttachServerConfig, server_info};
pub use store::{
    InviteAck, InviteRequest, ServerInfo, invite_ack_path, invites_dir, read_server_info,
    write_server_info,
};
pub use token::PairingLink;
