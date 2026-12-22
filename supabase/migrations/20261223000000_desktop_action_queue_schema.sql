-- RAZA TECH AI: additive schema groundwork for owner-approved, locally-confirmed desktop actions.
-- This migration only expands the queue schema. The Windows agent must still validate every
-- action, show a local consent dialog, enforce a foreground-app allowlist, and support stop/cancel.
-- No keyboard or mouse action is executable until the corresponding agent/API implementation ships.

alter table public.agent_device_commands
  drop constraint if exists agent_device_commands_command_type_check;

alter table public.agent_device_commands
  add constraint agent_device_commands_command_type_check
  check (command_type in ('list_folder_metadata', 'desktop_action')) not valid;

alter table public.agent_device_commands
  drop constraint if exists agent_device_commands_payload_check;

alter table public.agent_device_commands
  add constraint agent_device_commands_payload_check
  check (
    (
      command_type = 'list_folder_metadata'
      and jsonb_typeof(payload) = 'object'
      and payload = '{}'::jsonb
    )
    or
    (
      command_type = 'desktop_action'
      and jsonb_typeof(payload) = 'object'
      and case
        when jsonb_typeof(payload->'actions') = 'array'
          then jsonb_array_length(payload->'actions') between 1 and 10
        else false
      end
      and payload->>'target_process' in ('chrome', 'msedge', 'notepad', 'explorer')
      and payload->>'local_confirmation_required' = 'true'
      and payload->>'expires_in_seconds' = '60'
    )
  ) not valid;

create index if not exists agent_device_commands_desktop_action_queue_idx
  on public.agent_device_commands (device_id, status, created_at)
  where command_type = 'desktop_action';
