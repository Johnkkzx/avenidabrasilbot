-- Avenida Brasil RP - ponte segura de rename FiveM -> Discord.
-- Configure os convars no server.cfg. Nunca coloque o token no client-side.
local endpoint = GetConvar('avenida_rename_url', 'http://127.0.0.1:30129/api/rename')
local secret = GetConvar('avenida_rename_secret', '')

local function validDiscordId(value)
    value = tostring(value or '')
    return #value >= 17 and #value <= 20 and value:match('^%d+$') ~= nil
end

local function renameDiscordMember(discordId, nickname)
    if not validDiscordId(discordId) then
        print('[Avenida Rename] discordId inválido.')
        return
    end
    nickname = tostring(nickname or ''):gsub('[\r\n%z]', '')
    if nickname == '' or #nickname > 32 then
        print('[Avenida Rename] Nickname deve ter entre 1 e 32 caracteres.')
        return
    end
    if secret == '' then
        print('[Avenida Rename] avenida_rename_secret não configurado.')
        return
    end

    PerformHttpRequest(endpoint, function(status, body)
        if status == 200 then
            print(('[Avenida Rename] Apelido atualizado no Discord para %s.'):format(discordId))
        else
            print(('[Avenida Rename] Falha HTTP %s: %s'):format(status, tostring(body or ''):sub(1, 180)))
        end
    end, 'POST', json.encode({ discordId = discordId, nickname = nickname }), {
        ['Content-Type'] = 'application/json',
        ['Authorization'] = 'Bearer ' .. secret
    })
end

-- Outros resources podem chamar este evento server-side:
-- TriggerEvent('avenida:renameDiscord', discordId, 'Novo Apelido')
AddEventHandler('avenida:renameDiscord', renameDiscordMember)

exports('RenameDiscordMember', renameDiscordMember)
