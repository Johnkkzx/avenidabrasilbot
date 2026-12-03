export const questions = [
 'Qual será o nome e sobrenome do seu personagem?',
 'Qual será a idade do seu personagem?',
 'Crie uma história para seu personagem, incluindo seu passado, objetivos e motivações. (Mínimo de 5 linhas ou 350 caracteres.)',
 'O que é OOC no GTA RP?',
 'O que é IC no GTA RP?',
 'O que é COMBAT LOGGING no GTA RP?',
 'O que é RDM no GTA RP?',
 'O que é VDM no GTA RP?',
 'O que é METAGAMING no GTA RP?',
 'O que é POWERGAMING no GTA RP?',
 'O que é DARK RP no GTA RP?',
 'O que é FAIL RP no GTA RP?',
 'O que é AMOR À VIDA no GTA RP?',
 'O que é ANTI-RP no GTA RP?',
 'O que é REVENGE KILL (RK) no GTA RP?',
 'O que é NEW LIFE RULE (NLR) no GTA RP?',
 'O que é COP BAITING no GTA RP?',
 'O que é CAR JACKING no GTA RP?',
 'O que é FORÇAR RP no GTA RP?',
 'O que é SAFE ZONE no GTA RP?',
 'O que é CHARACTER BREAK no GTA RP?',
 'Qual é a diferença entre RDM e VDM?',
 'Qual é a diferença entre METAGAMING e POWERGAMING?',
 'O que significa valorizar a vida do seu personagem?',
 'Em quais circunstâncias é permitido sair de uma ação de RP?',
 'É permitido utilizar informações obtidas pelo Discord dentro do RP? Justifique.',
 'É permitido reconhecer um jogador apenas pela voz enquanto ele utiliza máscara? Explique.',
 'É permitido reagir a um assalto quando três criminosos estão apontando armas para você? Justifique.',
 'Se você sofrer RDM durante uma ação, como deverá proceder?',
 'Se seu jogo travar durante uma abordagem policial, o que deverá fazer ao retornar?',
 'Se você descobrir que seu amigo está sendo sequestrado por meio de uma transmissão no Discord, poderá utilizar essa informação dentro do RP? Justifique.',
 'Se seu personagem for gravemente ferido durante um confronto, como deverá interpretar a situação?',
 'Se um policial cometer uma infração durante uma abordagem, você poderá interromper a ação para discutir? Justifique.',
 'Se você encontrar um jogador inconsciente após um tiroteio, poderá roubar todos os pertences dele? Justifique conforme as regras da cidade.',
 'Se você for rendido por criminosos e possuir uma arma escondida, poderá utilizá-la para reagir? Explique.',
 'Qual é a importância de manter a personalidade e a história do seu personagem durante o RP?',
 'Por que você deseja entrar em nossa cidade?',
 'O que você poderá acrescentar ao RP da nossa cidade?'
];

export function normalizeAnswer(answer) {
  return String(answer??'').replace(/\r\n?|\u2028|\u2029/g,'\n').replace(/\u200b/g,'').trim();
}
export function validateAnswer(index, answer) {
  const text=normalizeAnswer(answer);
  if(!text)return 'Escreva uma resposta.';
  if(text.length>3000)return 'Use até 3.000 caracteres.';
  if(index===0&&text.split(/\s+/).length<2)return 'Informe nome e sobrenome do personagem.';
  if(index===1&&!/^\d{1,3}(?:\s*anos?)?$/i.test(text))return 'Informe a idade do personagem, por exemplo: 18 ou 18 anos.';
  if(index===2){
    const lines=text.split('\n').filter(line=>line.trim()).length;
    if(lines<5&&text.length<350)return `A história precisa de 5 linhas não vazias OU 350 caracteres. Sua resposta tem ${lines} linha(s) e ${text.length} caracteres. Clique em Responder para completar o texto, que ficou preenchido.`;
  }
  return null;
}

