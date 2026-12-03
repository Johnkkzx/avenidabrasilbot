import test from 'node:test';
import assert from 'node:assert/strict';
import {managementRoleIds,ticketCategoryId,ticketStaffRoleIds,canAccessTicketRole,staffPointRoleIds,isRestrictedTicketHistory,generalLogRoleIds} from '../src/ticket-policy.mjs';
import {mayClose} from '../src/core.mjs';

const roles={
  director:'director',coordinator:'coordinator',supervisor:'supervisor',admin:'admin',
  moderator:'moderator',support:'support',apprentice:'apprentice',
  staffPoint:'staff-point',finance:'finance'
};
const channels={ticketCategory:'legacy-category',ticketCategories:{
  suporte:'cat-support',financeiro:'cat-finance',recurso_banimento:'cat-appeal',
  denuncia:'cat-reports',denuncia_staff:'cat-staff-reports',parceria:'cat-partners'
}};

test('cada opção usa a categoria configurada pelo proprietário',()=>{
  assert.equal(ticketCategoryId('suporte',channels),'cat-support');
  assert.equal(ticketCategoryId('financeiro',channels),'cat-finance');
  assert.equal(ticketCategoryId('recurso_banimento',channels),'cat-appeal');
  assert.equal(ticketCategoryId('denuncia',channels),'cat-reports');
  assert.equal(ticketCategoryId('denuncia_staff',channels),'cat-staff-reports');
  assert.equal(ticketCategoryId('parceria',channels),'cat-partners');
  assert.equal(ticketCategoryId('comunidade',channels),'legacy-category');
});

test('suporte, recurso e denúncia comum são visíveis ao cargo de ponto',()=>{
  for(const kind of ['suporte','recurso_banimento','denuncia']) {
    assert.equal(canAccessTicketRole(['staff-point'],kind,roles),true,kind);
    assert.equal(canAccessTicketRole(['finance'],kind,roles),false,kind);
  }
});

test('financeiro é restrito ao cargo financeiro e à gestão',()=>{
  assert.equal(canAccessTicketRole(['finance'], 'financeiro', roles),true);
  assert.equal(canAccessTicketRole(['staff-point'], 'financeiro', roles),false);
  assert.equal(canAccessTicketRole(['supervisor'], 'financeiro', roles),true);
});

test('denúncia staff e parceria só são visíveis à gestão (supervisão para cima)',()=>{
  for(const kind of ['denuncia_staff','parceria']) {
    assert.equal(canAccessTicketRole(['supervisor'],kind,roles),true,kind);
    assert.equal(canAccessTicketRole(['coordinator'],kind,roles),true,kind);
    assert.equal(canAccessTicketRole(['staff-point'],kind,roles),false,kind);
    assert.equal(canAccessTicketRole(['moderator'],kind,roles),false,kind);
  }
});

test('Cargos de gestão têm poderes comuns, mas tickets sensíveis respeitam Supervisor para cima',()=>{
  const managers=managementRoleIds(roles);
  assert.deepEqual(managers,['director','coordinator','supervisor','admin']);
  for(const role of managers)assert.equal(mayClose([role],roles,'suporte'),true,role);
  assert.equal(mayClose(['moderator'],roles,'suporte'),true,'moderador pode atuar em tickets comuns');
  for(const role of ['director','coordinator','supervisor']) {
    assert.equal(mayClose([role],roles,'financeiro'),true,role);
    assert.equal(mayClose([role],roles,'denuncia_staff'),true,role);
  }
  for(const role of ['admin','moderator','staff-point']) {
    assert.equal(mayClose([role],roles,'financeiro'),false,role);
    assert.equal(mayClose([role],roles,'parceria'),false,role);
  }
  assert.equal(mayClose(['staff-point'],roles,'suporte'),true);
});


test('o cargo de ponto e os cargos da staff usam a mesma lista de acesso',()=>{
  const point=staffPointRoleIds(roles);
  for(const id of ['staff-point','director','coordinator','supervisor','admin','moderator','support','apprentice'])assert.equal(point.includes(id),true,id);
});

test('históricos sensíveis não são enviados ao canal visível à staff de ponto',()=>{
  for(const kind of ['financeiro','denuncia_staff','parceria'])assert.equal(isRestrictedTicketHistory(kind),true,kind);
  for(const kind of ['suporte','recurso_banimento','denuncia'])assert.equal(isRestrictedTicketHistory(kind),false,kind);
});

test('log geral e histórico financeiro ficam restritos à Direção e Administração',()=>{
  assert.deepEqual(generalLogRoleIds(roles),['director','admin']);
});

test('Moderador mantém acesso de staff normal, sem poderes de gestão de painéis/allowlist',()=>{
  assert.equal(managementRoleIds(roles).includes('moderator'),false);
  assert.equal(ticketStaffRoleIds('suporte',roles).includes('moderator'),true);
  assert.equal(canAccessTicketRole(['moderator'],'suporte',roles),true);
  assert.equal(canAccessTicketRole(['moderator'],'denuncia_staff',roles),false);
});
