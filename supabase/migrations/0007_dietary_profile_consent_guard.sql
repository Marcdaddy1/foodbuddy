-- FoodBuddy — 0007_dietary_profile_consent_guard
--
-- Dietary profiles start being saved to accounts. Allergies are health data
-- (UK/EU GDPR Art. 9), so a row may only exist with explicit consent. The
-- database now enforces that rather than trusting the app:
--   * consent_version has no default, so an insert that does not say which
--     wording the user agreed to is rejected;
--   * consent_given_at is stamped by the server and can never be null.
-- Withdrawing consent deletes the row; there is no "consent = false" state.
--
-- The table was empty when this was written, so NOT NULL needs no backfill.

alter table public.dietary_profiles
  add column if not exists consent_version text;

alter table public.dietary_profiles
  alter column consent_version set not null,
  alter column consent_given_at set default now(),
  alter column consent_given_at set not null;

comment on column public.dietary_profiles.consent_version is
  'Which consent wording the user agreed to (see DIETARY_CONSENT_VERSION in the app). No default on purpose: a row cannot be created without it.';
comment on column public.dietary_profiles.consent_given_at is
  'When the user explicitly agreed to store this profile. Stamped by the server on insert. Withdrawing consent deletes the row.';

-- Signed-out clients never need this table. With the grant in place RLS gave
-- them an empty result, which looks the same as "this user has nothing saved";
-- without it they get an error, which the app treats as "could not check".
revoke all on public.dietary_profiles from anon;
