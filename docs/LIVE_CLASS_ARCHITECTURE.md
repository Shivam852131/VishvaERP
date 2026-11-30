# Vishva ERP — Live Classes Architecture

## Current Reality vs Target Model
- **LiveKit Status**: LiveKit is **not implemented** in either repository.
- **Active Provider**: **Jitsi Meet** (`https://meet.jit.si`) is the primary WebRTC conference provider in both platforms:
  - **Web Platform**: Embeds Jitsi via `window.JitsiMeetExternalAPI` in `frontend/live/live-admin-pages.js`.
  - **Mobile Platform**: Native WebRTC conference using `@jitsi/react-native-sdk: 12.1.5` in `src/jitsi/` with Google Meet fallback.

## Room Derivation & Token Security
Room names are derived deterministically on the server from the class session ID to ensure all enrolled students and faculty join the identical session:
```javascript
function inAppRoomForSession(session) {
  return `https://meet.jit.si/vishva-erp-live_class-${session._id}`;
}
```
If configured with a self-hosted Jitsi instance, `signJitsiToken` in `src/services/jitsi.js` mints short-lived HS256 JWTs with room and moderator claims without exposing private secrets to the client.

## Recommended LiveKit Migration Plan (Subject to Owner Approval)
1. Maintain Jitsi as the baseline free-tier WebRTC provider.
2. If self-hosted LiveKit OSS is selected by the owner:
   - Deploy LiveKit server with Coturn STUN/TURN on a dedicated instance.
   - Implement `livekit-server-sdk` token minting endpoint on the backend.
   - Integrate `@livekit/react-native` and `@livekit/components-react` into mobile and web frontends.
