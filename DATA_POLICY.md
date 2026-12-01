# Pramana demo data policy

Pramana is a portfolio demonstration built on historical FIR aggregates. Deploy it using a separate database and dedicated demo accounts. Map points represent approximate aggregate grid centers.

The optional historical FIR view stores annual counts and grouped hotspot counts at coarse grid centers. A cluster requires at least ten reports in the same area, grid cell, and year for the selected group or across all groups. The import reads the CSV on a controlled host and keeps it out of the deployment and Git. The historical database excludes individual FIRs, identifiers, and record-level locations. District permissions apply to all historical counts and map markers.

The API authenticates each protected request. An inspector reads their assigned district, a superintendent reads the configured set of districts, and an analyst or DGP reads FIR aggregates statewide. Station-only accounts cannot read area aggregates. Activity history is restricted to DGP accounts. A one-click DGP guest can read only their own activity. An assigned DGP account can read activity and review sessions across the demo. Every role can open their own saved sessions. Only the session owner may write to or delete a session and submit feedback for its messages.

The application stores demo account information, password hashes, login session identifiers, normalized search filters, answers, citations, feedback and selected activity events. It omits raw prompts and audio from the database and application audit records. API logs record error types without raw database errors. Session storage holds a short-lived token until logout or tab closure. Logout revokes the token in the database when the API is available.

Voice transcription is disabled by default. When enabled, explicit recording sends demo audio to Gemini for transcription, then presents the transcript for review. Use synthetic speech only. Review the provider's data-handling settings before enabling it. The application does not send text searches, catalog rows or stored histories to Gemini.

One-click demo accounts expire after one hour. The maintenance command removes the accounts and their chats one day after expiry. The audit log keeps a snapshot of the actor and role for the configured activity retention period.

Run the maintenance command from a scheduled job to purge expired guest accounts and login sessions, activity older than 90 days, and messages and inactive sessions older than 365 days. The repository supplies the command. Its schedule is configured in the deployment environment.
