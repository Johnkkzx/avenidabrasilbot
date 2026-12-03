local RESOURCE = GetCurrentResourceName()
local DATA_FILE = 'bridge-data.json'
local BRIDGE_SECRET = GetConvar('avenida_qbox_bridge_token', '')
local ACE_GROUP = 'group.avenida_whitelisted'
local ACE_PERMISSION = GetConvar('avenida_qbox_ace_permission', 'avenida.whitelisted')
local TOKEN_TTL = 14 * 24 * 60 * 60 * 1000

local state = { tokens = {}, granted = {} }
local function loadState()
  local raw = LoadResourceFile(RESOURCE, DATA_FILE)
  if raw and raw ~= '' then
    local ok, parsed = pcall(json.decode, raw)
    if ok and type(parsed) == 'table' then
      state.tokens = type(parsed.tokens) == 'table' and parsed.tokens or {}
      state.granted = type(parsed.granted) == 'table' and parsed.granted or {}
    end
  end
end
local function saveState()
  SaveResourceFile(RESOURCE, DATA_FILE, json.encode(state), -1)
end
local function validDiscordId(value)
  local s = tostring(value or '')
  return #s >= 17 and #s <= 20 and s:match('^%d+$') ~= nil
end
local function randomToken()
  local parts = {}
  for i = 1, 8 do parts[#parts + 1] = string.format('%08x', GetRandomIntInRange(0, 2147483646) + GetGameTimer()) end
  return table.concat(parts)
end
local function addPrincipal(discordId)
  ExecuteCommand(('add_principal identifier.discord:%s %s'):format(discordId, ACE_GROUP))
  state.granted[discordId] = { active = true, updatedAt = os.time() }
  saveState()
end
local function removePrincipal(discordId)
  ExecuteCommand(('remove_principal identifier.discord:%s %s'):format(discordId, ACE_GROUP))
  if state.granted[discordId] then state.granted[discordId].active = false; state.granted[discordId].updatedAt = os.time() end
  saveState()
end
local function respond(res, status, payload)
  res.writeHead(status, { ['Content-Type'] = 'application/json; charset=utf-8', ['Cache-Control'] = 'no-store' })
  res.send(json.encode(payload))
end

loadState()

-- Command is intended for the server console/staff. Issue one-time identity tokens to a Discord ID.
RegisterCommand('abwl-token', function(source, args)
  if source ~= 0 and not IsPlayerAceAllowed(source, 'avenida.whitelist.issue') then
    TriggerClientEvent('chat:addMessage', source, { args = { '^1Avenida WL', 'Sem permissão para emitir tokens.' } })
    return
  end
  local discordId = tostring(args[1] or '')
  if not validDiscordId(discordId) then
    local message = 'Uso: abwl-token <DiscordID>'
    if source == 0 then print('[Avenida QBOX] ' .. message) else TriggerClientEvent('chat:addMessage', source, { args = { '^1Avenida WL', message } }) end
    return
  end
  local token = randomToken()
  state.tokens[token] = { discordId = discordId, createdAt = os.time(), expiresAt = os.time() + (TOKEN_TTL / 1000), validated = false, used = false }
  saveState()
  local message = ('Token de allowlist para Discord %s: %s'):format(discordId, token)
  if source == 0 then print('[Avenida QBOX] ' .. message) else TriggerClientEvent('chat:addMessage', source, { args = { '^2Avenida WL', message } }) end
end, false)

-- Reapply only the dedicated ACE principal managed by this resource; no character/database rows are touched.
AddEventHandler('onResourceStart', function(resourceName)
  if resourceName ~= RESOURCE then return end
  for discordId, record in pairs(state.granted) do
    if record.active == true and validDiscordId(discordId) then
      ExecuteCommand(('add_principal identifier.discord:%s %s'):format(discordId, ACE_GROUP))
    end
  end
end)

SetHttpHandler(function(req, res)
  if req.path ~= '/api' then return respond(res, 404, { ok = false, error = 'Not found' }) end
  if req.method ~= 'POST' then return respond(res, 405, { ok = false, error = 'POST required' }) end
  if BRIDGE_SECRET == '' then return respond(res, 503, { ok = false, error = 'Bridge secret is not configured' }) end
  local auth = tostring(req.headers and (req.headers.authorization or req.headers.Authorization) or '')
  if auth ~= ('Bearer ' .. BRIDGE_SECRET) then return respond(res, 401, { ok = false, error = 'Unauthorized' }) end
  req.setDataHandler(function(raw)
    local ok, body = pcall(json.decode, raw or '{}')
    if not ok or type(body) ~= 'table' then return respond(res, 400, { ok = false, error = 'Invalid JSON' }) end
    local action = tostring(body.action or '')
    local discordId = tostring(body.discordId or '')
    if action == 'health' then
      return respond(res, 200, { ok = true, resource = RESOURCE, qbox = GetResourceState('qbx_core'), whitelistPermission = ACE_PERMISSION })
    end
    if not validDiscordId(discordId) then return respond(res, 400, { ok = false, error = 'Invalid Discord ID' }) end
    if action == 'validate' then
      local token = tostring(body.releaseToken or '')
      local record = state.tokens[token]
      if not record or record.discordId ~= discordId or record.used or record.expiresAt < os.time() then
        return respond(res, 403, { ok = false, error = 'Invalid, expired or already used release token' })
      end
      record.validated = true; record.validatedAt = os.time(); saveState()
      return respond(res, 200, { ok = true, validated = true })
    end
    if action == 'grant' then
      local mode = tostring(body.mode or 'approve')
      if mode == 'approve' then
        local found
        for _, record in pairs(state.tokens) do
          if record.discordId == discordId and record.validated and not record.used and record.expiresAt >= os.time() then found = record; break end
        end
        if not found then return respond(res, 403, { ok = false, error = 'No validated release token is pending for this Discord ID' }) end
        found.used = true; found.usedAt = os.time()
      elseif mode == 'restore' then
        if not state.granted[discordId] then return respond(res, 404, { ok = false, error = 'No whitelist record managed by this resource exists for this Discord ID' }) end
      else
        return respond(res, 400, { ok = false, error = 'Unknown grant mode' })
      end
      addPrincipal(discordId)
      return respond(res, 200, { ok = true, granted = true, discordId = discordId, mode = mode })
    end
    if action == 'revoke' then
      if not state.granted[discordId] then return respond(res, 404, { ok = false, error = 'No whitelist record managed by this resource exists for this Discord ID' }) end
      removePrincipal(discordId)
      return respond(res, 200, { ok = true, revoked = true, discordId = discordId })
    end
    return respond(res, 400, { ok = false, error = 'Unknown action' })
  end)
end)

print(('[Avenida QBOX] Resource %s iniciado. QBOX state: %s'):format(RESOURCE, GetResourceState('qbx_core')))
