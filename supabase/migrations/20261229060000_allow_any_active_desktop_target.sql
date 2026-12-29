-- Align the latest desktop action queue constraint with the owner-approved
-- active-app flow. The device still validates every action and prompts locally.
alter table public.agent_device_commands
  drop constraint if exists agent_device_commands_payload_check;

alter table public.agent_device_commands
  add constraint agent_device_commands_payload_check
  check (
    (
      command_type = 'list_folder_metadata'
      and jsonb_typeof(payload) = 'object'
      and payload - 'task_id' = '{}'::jsonb
      and (
        not (payload ? 'task_id')
        or (payload->>'task_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      )
    )
    or
    (
      command_type = 'desktop_action'
      and jsonb_typeof(payload) = 'object'
      and payload - 'actions' - 'target_process' - 'local_confirmation_required' - 'expires_in_seconds' - 'task_id' = '{}'::jsonb
      and case
        when jsonb_typeof(payload->'actions') = 'array'
          then jsonb_array_length(payload->'actions') between 1 and 10
        else false
      end
      and payload->>'target_process' = 'any'
      and payload->>'local_confirmation_required' = 'true'
      and payload->>'expires_in_seconds' = '60'
      and (
        not (payload ? 'task_id')
        or (payload->>'task_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      )
    )
  ) not valid;
