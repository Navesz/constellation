# Como contribuir

Constellation aceita melhorias pequenas, verificáveis e orientadas à utilidade
real de quem acompanha um perfil do GitHub.

## Fluxo

1. Crie uma branch curta a partir de `main`.
2. Faça commits descritivos e focados.
3. Execute lint, tipos, testes e auditoria das dependências de produção.
4. Abra um pull request explicando o impacto para o produto e a verificação.
5. Mescle somente depois que o CI estiver aprovado.

## Textos em inglês e português

O inglês é o idioma padrão da interface, dos arquivos exportados e da API; o português
fica a um clique, em `?lang=pt`. Todo texto que uma pessoa lê mora em `lib/i18n/en.ts` e
`lib/i18n/pt-br.ts`, na mesma chave. O tipo do segundo arquivo sai do primeiro, o lint
recusa texto solto nos componentes de `app/`, e os testes procuram frases de um idioma nas
telas e nos arquivos do outro. As palavras impressas no mapa ficam em `lib/sky-text.ts`.

O `README.md` é em inglês e curto; o `README.pt-BR.md` guarda a descrição completa em português.

## Imagens do README

As imagens de `docs/sky` e o cartão `public/og.png` saem do próprio desenho, com as leituras
gravadas em `public/featured`. Depois de mudar o desenho ou essas leituras, rode
`npm run pictures`; um teste recusa imagens antigas e legendas que os dados não confirmam.

## Segurança do CI

Actions externas ficam fixadas pelo SHA completo de um release oficial, com a
versão legível ao lado. Ao atualizá-las, confirme que o commit pertence ao
repositório original, ajuste o comentário de versão e deixe o próprio workflow
validar a mudança em um pull request. O token do CI permanece com acesso somente
de leitura ao conteúdo do repositório.

A auditoria das dependências de produção roda em um job próprio, em cada pull
request, em cada push na `main` e toda segunda-feira. Ela não é uma verificação
obrigatória: um alerta publicado hoje não deve travar uma mudança que não tem
relação com ele. Quando esse job ficar vermelho, corrija a dependência em um
pull request separado; não ignore nem baixe o nível do alerta.

## Coautoria

Registre coautoria somente quando a pessoa contribuiu de verdade: programação em
par, revisão substancial ou sugestão aceita. Use o trailer no fim da mensagem de
commit, com o e-mail `users.noreply.github.com` do perfil dela:

```text
Co-authored-by: Nome do Parceiro <id+usuario@users.noreply.github.com>
```

O guia que deu origem a esta regra foi revisado com [@ElssoM](https://github.com/ElssoM).

## Integridade dos dados

- Nunca converta uma fonte indisponível em zero.
- Diferencie valores medidos de mínimos inferidos por um selo visível.
- Não incentive estrelas combinadas, atividade vazia ou respostas artificiais.
- Não registre tokens do GitHub, dados privados ou histórico local no repositório.
