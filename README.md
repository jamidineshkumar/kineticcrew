# Kinetic Crew HQ

A responsive, installable Crew HQ for Kinetic Crew. The GitHub Pages build uses static HTML/CSS/JavaScript, Supabase Auth, a PostgreSQL role-checked RPC backend, and a Supabase Edge Function for username/password login.

## GitHub Pages

https://jamidineshkumar.github.io/kineticcrew/

Every push to `main` runs the deployment workflow.

## Authentication

- Registration collects full name, unique username, email and password.
- Email verification is required before the account can sign in.
- Subsequent sign-in uses username + password.
- Passwords are managed only by Supabase Auth; they are never stored in `crew_profiles`.
- New accounts receive the Member role. Super Admin and Admin roles must be assigned separately.

## Database setup — dedicated Kinetic Crew project

The frontend configuration in `public/config.js` points to the dedicated Kinetic Crew Supabase project. It contains only the project URL and browser publishable key. Never put a service-role key or database password in this file.

Run these SQL migrations in order in the new project's SQL Editor:

1. `supabase/migrations/202610260001_kinetic_crew_hq.sql`
2. `supabase/migrations/202611090001_crew_usernames.sql`
3. `supabase/migrations/202611090002_profile_edit.sql`
4. `supabase/migrations/202611090003_attendance_events.sql`
5. `supabase/migrations/202611090004_initial_operator_roles.sql`
6. `supabase/migrations/202611090005_feature_suite.sql`
7. `supabase/migrations/202611090006_push_notifications.sql`
8. `supabase/migrations/202611100001_profile_photos_admin.sql`
9. `supabase/migrations/202611100002_social_profiles.sql`
10. `supabase/migrations/202611100003_profile_username_updates.sql`
11. `supabase/migrations/202611100003_settings_and_update_permissions.sql`
12. `supabase/migrations/202611100004_app_settings_intro.sql`
13. `supabase/migrations/202611100006_crew_wardrobe.sql`
14. `supabase/migrations/202611100007_crew_wardrobe_private_media.sql`
15. `supabase/migrations/202611100008_crew_intro_once.sql`
16. `supabase/migrations/202611100009_intro_backfill_release_121.sql`
17. `supabase/migrations/202611100010_social_feed_and_usernames.sql`
18. `supabase/migrations/202611100011_directory_follow_status_release_122.sql`
19. `supabase/migrations/202611100013_normalize_feature_rpc.sql`
20. `supabase/migrations/202611100014_release_123.sql`
21. `supabase/migrations/202611100015_profile_image_rpc.sql`
22. `supabase/migrations/202611100016_attendance_status_audit_reopen.sql`
23. `supabase/migrations/202611100017_attendance_roster_ids_and_finalize_audit.sql`
24. `supabase/migrations/20261114131555_poll_respondent_details.sql`
25. `supabase/migrations/20261124180000_attendance_roster_registration_number.sql`
26. `supabase/migrations/20261130120554_crew_operations_extensions_20261130.sql`

The migrations must be applied in the listed order. They create the crew tables and permission-checked APIs, add unique usernames and profile editing, implement QR/OTP attendance and event finalization, seed the initial operator role, add the feature suite (rehearsals, leave, expenses, memories, auditions, polls, chat and achievements), and add push-subscription storage. All application tables are prefixed `crew_`.

## Deploy username login Edge Function

The username/password login endpoint maps a username to its verified account email on the server and then calls Supabase Auth. It does not return the email address to the browser.

Deploy `supabase/functions/username-login/index.ts` as an Edge Function named `username-login`. Set these function secrets in the dedicated project:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`

The service-role key is used only inside the Edge Function to look up the username. Never expose it to the browser, GitHub source, or public logs. Deploy with the Supabase CLI after linking the new project, for example:

```sh
supabase login
supabase link --project-ref lkdfjiweqxshbbcadfna
supabase secrets set SUPABASE_URL=https://lkdfjiweqxshbbcadfna.supabase.co SUPABASE_ANON_KEY=<publishable-or-anon-key> SUPABASE_SERVICE_ROLE_KEY=<service-role-secret>
supabase functions deploy username-login
```

Do not commit the secret values. Use your local terminal to supply them.

## Supabase Auth configuration

In Authentication → URL Configuration, set the Site URL to the deployed Kinetic Crew URL and add this Redirect URL:

`https://jamidineshkumar.github.io/kineticcrew/**`

In Authentication → Email Templates, configure the signup/confirmation email to display the six-digit token using `{{ .Token }}`. The app verifies it with the Supabase `signup` OTP flow. Ensure email confirmations are enabled.

## First Super Admin

After the owner account has registered and verified its email, run this once in the Supabase SQL Editor, replacing the email with the owner's address:

```sql
update public.crew_profiles
set role = 'super_admin'
where lower(email) = lower('jamidinesh77@gmail.com')
returning email, username, role;
```

The Super Admin can then promote the intended Admin account from Crew Directory. Never grant Super Admin based only on a user-supplied email during public registration.

## Existing features

- Events and event registrations with capacity enforcement
- Crew calendar and participation leaderboard
- Rehearsal scheduling, leave requests and admin approvals
- External audition portal link (applications are handled outside Crew HQ)
- Crew polls with voting and results
- Shared memories, crew chat and achievement awards
- Crew announcements with audience selection
- Six-digit attendance OTPs with five-minute expiry and single-use verification
- Attendance desk and roster
- Crew directory and Super Admin role assignment
- Fun Zone mini-games (reaction test and random dance challenges)
- Credits and app information page
- Attendance status controls (present, absent, not attending), finalization lock, audit history and Super Admin reopening
- Dark neon UI, responsive mobile layout, and installable PWA shell
- New-member onboarding checklist for accounts created after the operations rollout
- Wardrobe stock quantities, member issue/return tracking and inventory history using the existing Wardrobe module
- Emergency announcements with critical priority and member acknowledgement using the existing announcements and push pipeline
- Super Admin encrypted application-data export and missing-record recovery

## Remaining integrations

- Push notifications while the app is closed require web-push subscription storage and a delivery service.
- SMS OTP/alerts require an SMS provider and verified sender configuration.
- A native Android APK/AAB has not been built; the current mobile delivery is an installable PWA.
- Event editing/deletion and additional management workflows remain future implementation work.
- The in-app encrypted backup covers selected application records only; it excludes Auth credentials, private chat messages, push tokens, PIN/security hashes and Storage file bytes. It is not a full PostgreSQL or media backup.
- Full database and Storage recovery still requires a separate off-project Supabase backup process.

## Security notes

- Browser configuration contains only a public publishable key.
- Password authentication is handled by Supabase Auth.
- Username-to-email resolution happens inside the Edge Function using the server-side service-role secret.
- Crew tables revoke direct browser-role access and use the server-side `crew_api` function for role-checked operations.


## Kinetic Music (2026-11-30)

- Added the separate Kinetic Music feature with member song suggestions, admin approval/rejection, member voting, and an approved shared library.
- Supports YouTube and Spotify source links plus admin-only licensed audio uploads to the private `kc-music-audio` bucket (25 MB maximum).
- Adds admin-managed general, rehearsal, performance, and event playlists/setlists, with song ordering controls and member visibility for published lists.
- Database migration: `20261130130053_kinetic_music_library_playlists_and_votes.sql`. Tables use RLS; members can submit and vote, while playlist management and audio uploads are restricted to admins/super admins.
- Home screen includes shortcuts to existing Events, Rehearsals, Crew Members, Kinetic Gram and Wardrobe features plus the new Kinetic Music page.
