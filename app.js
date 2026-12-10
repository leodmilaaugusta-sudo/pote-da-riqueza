/* POTE DA RIQUEZA AI — aplicação web progressiva (PWA) para Android e iPhone.
 * Sem dependências externas. Comunica com o Google Apps Script por HTTPS.
 * Todos os dados vindos do servidor são escapados antes de serem mostrados (proteção XSS). */
'use strict';

/* =========================== Estado =========================== */
const LS = {
  get: (k, d) => { try { const v = localStorage.getItem('pote_' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set: (k, v) => { try { localStorage.setItem('pote_' + k, JSON.stringify(v)); } catch (e) { /* cheio */ } },
  del: (k) => localStorage.removeItem('pote_' + k)
};
const S = {
  url: LS.get('url', ''),
  token: LS.get('token', ''),
  demo: LS.get('demo', false),
  painel: LS.get('painel', null),
  ocultar: LS.get('ocultar', false),
  aba: 'inicio',
  planAba: 'orcamento',
  filtros: { periodo: 'mes', tipo: '', texto: '', apagados: false },
  chat: LS.get('chat', []),
  instalarEvento: null
};
const CORES = ['#0F3D2E', '#C9A227', '#2E8B57', '#E3C35A', '#5FA37F', '#8C6D1F', '#A8D5BA', '#B5651D', '#3E6B5A', '#D9C27A'];
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));

/* =========================== Utilitários =========================== */
function esc(s) {
  return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function mt(n, semMoeda) {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  const [i, d] = Math.abs(v).toFixed(2).split('.');
  const txt = (v < 0 ? '-' : '') + i.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + d;
  if (S.ocultar) return '•••••' + (semMoeda ? '' : ' MT');
  return txt + (semMoeda ? '' : ' MT');
}
function mtCurto(n) {
  const v = Number(n) || 0;
  if (Math.abs(v) >= 1e6) return (v / 1e6).toFixed(1).replace('.', ',') + 'M';
  if (Math.abs(v) >= 1e3) return Math.round(v / 1e3) + 'k';
  return String(Math.round(v));
}
function pct(n) { return String(Math.round((Number(n) || 0) * 10) / 10).replace('.', ',') + '%'; }
function hojeISO() { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
function dataPT(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return d + '/' + m + '/' + y;
}
function dataRel(iso) {
  const h = hojeISO();
  const ontem = new Date(Date.now() - 86400000); const o = new Date(ontem.getTime() - ontem.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  if (iso === h) return 'Hoje';
  if (iso === o) return 'Ontem';
  const meses = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const [y, m, d] = iso.split('-');
  return Number(d) + ' ' + meses[Number(m) - 1] + (y !== h.slice(0, 4) ? ' ' + y : '');
}
function nomeMes(ym) {
  const meses = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  return meses[Number(ym.slice(5, 7)) - 1];
}
/** Converte *negrito* e _itálico_ do estilo WhatsApp (depois de escapar). */
function formatarMsg(t) {
  return esc(t).replace(/\*([^*\n]+)\*/g, '<strong>$1</strong>').replace(/(^|\s)_([^_\n]+)_/g, '$1<em>$2</em>');
}
function icone(cat) {
  const c = (S.painel && S.painel.categorias || []).find((x) => x.nome === cat);
  return c && c.icone ? c.icone : '💰';
}
function toast(msg, erro) {
  $$('.aviso-toast').forEach((e) => e.remove());
  const t = document.createElement('div');
  t.className = 'aviso-toast' + (erro ? ' erro' : '');
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), erro ? 5000 : 2800);
}
let carregamentos = 0;
function carregando(on) {
  carregamentos += on ? 1 : -1;
  let b = $('.carregando');
  if (carregamentos > 0 && !b) { b = document.createElement('div'); b.className = 'carregando'; document.body.appendChild(b); }
  if (carregamentos <= 0 && b) { b.remove(); carregamentos = 0; }
}

/* =========================== API =========================== */
async function api(acao, dados, silencioso) {
  if (S.demo) return Demo.api(acao, dados || {});
  if (!silencioso) carregando(true);
  try {
    const r = await fetch(S.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // pedido "simples": sem pré-verificação CORS
      body: JSON.stringify({ acao: acao, token: S.token, dados: dados || {} }),
      redirect: 'follow',
      credentials: 'omit'
    });
    let j;
    try { j = await r.json(); } catch (e) { throw new Error('Resposta inválida do servidor. Confirma o URL da Aplicação Web e se está implementada para "Qualquer pessoa".'); }
    if (!j.ok) {
      const err = new Error(j.erro || 'Erro desconhecido');
      err.duplicado = j.duplicado;
      if (j.sessao) { sair(true); }
      throw err;
    }
    return j.dados;
  } catch (e) {
    if (e instanceof TypeError) throw new Error('Sem ligação ao servidor. Verifica a internet.');
    throw e;
  } finally { if (!silencioso) carregando(false); }
}

/* =========================== Entrada =========================== */
function renderEntrada(erro) {
  $('#raiz').innerHTML = `
  <div class="entrada">
    <div class="marca">
      <img src="icons/icon-192.png" alt="">
      <h1>POTE DA <span>RIQUEZA</span> AI</h1>
      <p class="slogan">O teu dinheiro, o teu controlo, a tua riqueza.</p>
    </div>
    <form class="cartao-entrada" id="form-entrada" autocomplete="on">
      <h2>Entrar</h2>
      <p class="ajuda">Usa o endereço da tua Aplicação Web (Google Apps Script) e a senha que criaste na folha.</p>
      <label class="campo"><span>Endereço do servidor (URL da Aplicação Web)</span>
        <input name="url" type="url" inputmode="url" required placeholder="https://script.google.com/macros/s/.../exec" value="${esc(S.url)}"></label>
      <label class="campo"><span>Senha da aplicação</span>
        <input name="senha" type="password" required minlength="8" autocomplete="current-password" placeholder="A tua senha da app (não é o PIN do banco)"></label>
      ${erro ? `<div class="alerta alto">${esc(erro)}</div>` : ''}
      <button class="btn dourado" type="submit">Entrar</button>
    </form>
    <div style="text-align:center"><button class="link-claro" id="ver-demo">Ver demonstração (sem dados reais)</button></div>
  </div>`;
  $('#form-entrada').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    // Aceita o endereço mesmo com espaços, quebras de linha ou texto à volta (ex.: copiado de uma mensagem).
    const bruto = String(f.get('url') || '').replace(/\s+/g, '');
    const achado = bruto.match(/https:\/\/script\.google\.com\/(?:a\/[^/]+\/)?macros\/s\/[A-Za-z0-9_-]{20,}\/exec/);
    const url = achado ? achado[0] : bruto;
    if (!achado) { renderEntrada('O endereço deve começar por https://script.google.com/macros/s/ e terminar em /exec. Cola-o outra vez (de preferência pelo código QR).'); return; }
    S.url = url; LS.set('url', url); S.demo = false; LS.set('demo', false);
    const btn = ev.target.querySelector('button'); btn.disabled = true; btn.textContent = 'A entrar…';
    try {
      const r = await api('login', { senha: f.get('senha'), dispositivo: dispositivo() });
      S.token = r.token; LS.set('token', r.token);
      renderApp(); ir(location.hash.replace('#', '') || 'inicio');
    } catch (e) {
      // No ecrã de entrada, "sem ligação" com internet ativa quase sempre significa endereço errado.
      const semRede = /Sem ligação/.test(e.message);
      renderEntrada(semRede && navigator.onLine
        ? 'Não consegui falar com o servidor. A internet parece estar a funcionar, por isso o mais provável é o endereço ter uma letra a mais ou a menos. Confirma que termina em …/exec e cola-o outra vez pelo código QR.'
        : e.message);
    }
  };
  $('#ver-demo').onclick = () => { S.demo = true; LS.set('demo', true); S.token = 'demo'; renderApp(); ir('inicio'); };
}
function dispositivo() {
  const ua = navigator.userAgent;
  return (/iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : 'Computador') + ' · ' + (navigator.standalone || matchMedia('(display-mode: standalone)').matches ? 'app instalada' : 'navegador');
}
async function sair(expirou) {
  if (!expirou && !S.demo) { try { await api('logout', {}, true); } catch (e) { /* ignora */ } }
  S.token = ''; LS.del('token'); LS.del('painel'); LS.del('chat'); S.painel = null; S.chat = [];
  if (S.demo) { S.demo = false; LS.set('demo', false); }
  renderEntrada(expirou ? 'A sessão expirou. Entra de novo.' : '');
}

/* =========================== Estrutura =========================== */
const ABAS = [
  ['inicio', '🏠', 'Início'], ['movimentos', '📜', 'Histórico'], ['assistente', '💬', 'Assistente'],
  ['planear', '🎯', 'Planear'], ['mais', '☰', 'Mais']
];
function renderApp() {
  $('#raiz').innerHTML = `
  <div class="app">
    ${S.demo ? '<div class="faixa-demo">Modo demonstração — os dados são fictícios e nada é guardado.</div>' : ''}
    <header class="topo">
      <img src="icons/icon-192.png" alt="">
      <div class="titulo"><b>POTE DA RIQUEZA AI</b><small id="sub-titulo">O teu dinheiro, o teu controlo</small></div>
      <button class="icone-btn" id="btn-ocultar" aria-label="Ocultar valores">${S.ocultar ? '🙈' : '👁️'}</button>
      <button class="icone-btn" id="btn-atualizar" aria-label="Atualizar">⟳</button>
    </header>
    <main class="conteudo" id="conteudo"></main>
    <button class="fab" id="fab" aria-label="Novo movimento">+</button>
    <nav class="nav">${ABAS.map(([id, i, n]) => `<button data-aba="${id}" class="${id === 'assistente' ? 'central' : ''}"><span class="i">${i}</span>${n}</button>`).join('')}</nav>
  </div>`;
  $$('.nav button').forEach((b) => (b.onclick = () => ir(b.dataset.aba)));
  $('#fab').onclick = () => modalMovimento();
  $('#btn-ocultar').onclick = () => { S.ocultar = !S.ocultar; LS.set('ocultar', S.ocultar); $('#btn-ocultar').textContent = S.ocultar ? '🙈' : '👁️'; ir(S.aba); };
  $('#btn-atualizar').onclick = () => { carregarPainel(true); if (S.aba !== 'inicio') ir(S.aba); };
}
function ir(aba) {
  if (aba === 'novo') { aba = 'inicio'; setTimeout(() => modalMovimento(), 50); }
  if (!ABAS.some((a) => a[0] === aba)) aba = 'inicio';
  S.aba = aba;
  history.replaceState(null, '', '#' + aba);
  $$('.nav button').forEach((b) => b.classList.toggle('ativo', b.dataset.aba === aba));
  $('#fab').classList.toggle('oculto', aba === 'assistente');
  const c = $('#conteudo');
  c.style.padding = aba === 'assistente' ? '0' : '';
  c.style.maxWidth = aba === 'assistente' ? 'none' : '';
  ({ inicio: viewInicio, movimentos: viewMovimentos, assistente: viewAssistente, planear: viewPlanear, mais: viewMais })[aba]();
  window.scrollTo(0, 0);
}

/* =========================== Início =========================== */
async function carregarPainel(forcar) {
  if (S.painel && !forcar && S.aba === 'inicio') viewInicio();
  try {
    S.painel = await api('painel');
    LS.set('painel', S.painel);
    if (S.aba === 'inicio') viewInicio();
  } catch (e) { toast(e.message, true); }
}
function variacao(a, b) {
  if (!b) return '';
  const p = Math.round((a - b) / b * 100);
  return (p > 0 ? '▲ ' : p < 0 ? '▼ ' : '') + Math.abs(p) + '% vs mês anterior';
}
function viewInicio() {
  const P = S.painel;
  const c = $('#conteudo');
  if (!P) { c.innerHTML = '<div class="vazio">A carregar o teu painel…</div>'; carregarPainel(); return; }
  const cats = Object.entries(P.mes.porCategoria || {}).sort((a, b) => b[1] - a[1]);
  c.innerHTML = `
    <section class="saldo">
      <div class="rotulo">Saldo disponível</div>
      <div class="valor num">${mt(P.saldos.disponivel ?? P.saldos.total, true)} <small>MT</small></div>
      ${P.saldos.poupanca ? `<div class="extra">🐷 Poupança <b class="num">${mt(P.saldos.poupanca)}</b> · Total <b class="num">${mt(P.saldos.total)}</b></div>` : ''}
      <div class="mini">
        <div><span>🟢 Receitas do mês</span><b class="num">${mt(P.mes.receitas)}</b><div class="var">${esc(variacao(P.mes.receitas, P.mesAnterior.receitas))}</div></div>
        <div><span>🔴 Despesas do mês</span><b class="num">${mt(P.mes.despesas)}</b><div class="var">${esc(variacao(P.mes.despesas, P.mesAnterior.despesas))}</div></div>
      </div>
    </section>

    ${P.alertas.length ? `<div class="secao-titulo"><h3>Alertas</h3></div>${P.alertas.map((a) => `<div class="alerta ${esc(a.nivel)}">${esc(a.texto)}</div>`).join('')}` : ''}

    <div class="secao-titulo"><h3>Contas</h3><button data-ir="contas">Gerir</button></div>
    <div class="contas">${P.saldos.contas.filter((x) => x.ativa || x.saldo).map((x) => `
      <div class="conta"><span>${esc(x.nome)}</span><b class="num ${x.saldo < 0 ? 'neg' : ''}">${mt(x.saldo)}</b></div>`).join('')}</div>

    <div class="secao-titulo"><h3>Despesas por categoria</h3><span style="font-size:12px;color:var(--texto-2)">este mês</span></div>
    <div class="cartao">${cats.length ? `<div class="grafico-cat">${donut(cats, P.mes.despesas)}
      <ul class="legenda">${cats.slice(0, 7).map(([k, v], i) => `<li><i style="background:${CORES[i % CORES.length]}"></i><span>${esc(icone(k))} ${esc(k)}</span><b class="num">${mt(v, true)}</b></li>`).join('')}</ul></div>`
      : '<div class="vazio">Ainda sem despesas este mês. Toca em + ou fala com o assistente.</div>'}</div>

    <div class="secao-titulo"><h3>Últimos 6 meses</h3></div>
    <div class="cartao barras">${barras(P.tendencia)}
      <div class="leg"><span><i style="background:var(--verde-3)"></i>Receitas</span><span><i style="background:var(--dourado)"></i>Despesas</span></div></div>

    ${P.orcamento.length ? `<div class="secao-titulo"><h3>Orçamento do mês</h3><button data-ir="orcamento">Ver tudo</button></div>
      <div class="cartao">${P.orcamento.slice(0, 4).map(barraOrc).join('')}</div>` : ''}

    ${P.metas.length ? `<div class="secao-titulo"><h3>Metas de poupança</h3><button data-ir="metas">Ver tudo</button></div>
      <div class="cartao">${P.metas.slice(0, 3).map(barraMeta).join('')}</div>` : ''}

    ${(P.dividas.devo || P.dividas.aReceber) ? `<div class="secao-titulo"><h3>Dívidas</h3><button data-ir="dividas">Ver tudo</button></div>
      <div class="cartao linha-flex"><span>📄 Eu devo<br><b class="num">${mt(P.dividas.devo)}</b></span><span style="text-align:right">📥 A receber<br><b class="num">${mt(P.dividas.aReceber)}</b></span></div>` : ''}

    <div class="secao-titulo"><h3>Movimentos recentes</h3><button data-ir="movimentos">Ver todos</button></div>
    <div class="cartao"><ul class="lista">${P.ultimos.length ? P.ultimos.map(itemMov).join('') : '<li class="vazio">Sem movimentos ainda.</li>'}</ul></div>
    <p style="text-align:center;font-size:12px;color:var(--texto-2)">Atualizado: ${esc((P.geradoEm || '').replace('T', ' ').slice(0, 16))} ${P.geminiAtivo ? '· IA Gemini ativa' : '· Motor de regras'}</p>`;
  ligarItens(c);
  $$('[data-ir]', c).forEach((b) => (b.onclick = () => {
    const d = b.dataset.ir;
    if (d === 'contas') { ir('mais'); subContas(); } else if (d === 'movimentos') ir('movimentos');
    else { S.planAba = d; ir('planear'); }
  }));
}
function donut(cats, total) {
  const R = 52, C = 2 * Math.PI * R;
  let acc = 0;
  const arcos = cats.map(([k, v], i) => {
    const frac = total ? v / total : 0;
    const s = `<circle r="${R}" cx="65" cy="65" fill="none" stroke="${CORES[i % CORES.length]}" stroke-width="20"
      stroke-dasharray="${(frac * C).toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${(-acc * C).toFixed(2)}" transform="rotate(-90 65 65)"><title>${esc(k)}: ${mt(v)}</title></circle>`;
    acc += frac;
    return s;
  }).join('');
  return `<svg viewBox="0 0 130 130" width="130" height="130" role="img" aria-label="Despesas por categoria">
    <circle r="${R}" cx="65" cy="65" fill="none" stroke="#E8F2EC" stroke-width="20"/>${arcos}
    <text x="65" y="62" text-anchor="middle" font-size="10" fill="#5B6E65">Total</text>
    <text x="65" y="78" text-anchor="middle" font-size="13" font-weight="800" fill="#10231B">${S.ocultar ? '•••' : esc(mtCurto(total))}</text></svg>`;
}
function barras(t) {
  const W = 320, H = 150, base = 120, max = Math.max(1, ...t.map((x) => Math.max(x.receitas, x.despesas)));
  const g = W / t.length, bw = Math.min(16, g / 3);
  const linhas = [0.5, 1].map((f) => `<line x1="0" x2="${W}" y1="${base - f * 100}" y2="${base - f * 100}" stroke="#E1E9E4" stroke-dasharray="3 3"/>
    <text x="0" y="${base - f * 100 - 3}" font-size="9" fill="#5B6E65">${S.ocultar ? '' : mtCurto(max * f)}</text>`).join('');
  const b = t.map((x, i) => {
    const cx = g * i + g / 2;
    const hr = x.receitas / max * 100, hd = x.despesas / max * 100;
    return `<rect x="${cx - bw - 1}" y="${base - hr}" width="${bw}" height="${hr}" rx="3" fill="#2E7D5B"><title>Receitas ${nomeMes(x.mes)}: ${mt(x.receitas)}</title></rect>
      <rect x="${cx + 1}" y="${base - hd}" width="${bw}" height="${hd}" rx="3" fill="#C9A227"><title>Despesas ${nomeMes(x.mes)}: ${mt(x.despesas)}</title></rect>
      <text x="${cx}" y="${base + 16}" text-anchor="middle" font-size="10" fill="#5B6E65">${nomeMes(x.mes)}</text>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Receitas e despesas dos últimos 6 meses">${linhas}<line x1="0" x2="${W}" y1="${base}" y2="${base}" stroke="#C9D6CF"/>${b}</svg>`;
}
function barraOrc(o) {
  const cls = o.pct >= 100 ? 'excedido' : o.pct >= 80 ? 'aviso' : '';
  return `<div style="margin-bottom:12px"><div class="linha-flex"><b>${esc(icone(o.categoria))} ${esc(o.categoria)}</b><span class="num">${mt(o.gasto)} / ${mt(o.limite)}</span></div>
    <div class="progresso ${cls}"><i style="width:${Math.min(100, o.pct)}%"></i></div>
    <div class="linha-flex"><span>${pct(o.pct)} usado</span><span class="num">${o.restante >= 0 ? 'Restam ' + mt(o.restante) : 'Excedido ' + mt(-o.restante)}</span></div></div>`;
}
function barraMeta(m) {
  return `<div style="margin-bottom:12px"><div class="linha-flex"><b>🎯 ${esc(m.nome)}</b><span class="num">${pct(m.pct)}</span></div>
    <div class="progresso"><i style="width:${Math.min(100, m.pct)}%"></i></div>
    <div class="linha-flex"><span class="num">${mt(m.atual)} de ${mt(m.alvo)}</span><span>${m.prazo ? 'até ' + esc(dataPT(m.prazo)) : ''}</span></div></div>`;
}
function itemMov(m) {
  const cls = m.tipo === 'RECEITA' ? 'rec' : m.tipo === 'DESPESA' ? 'des' : 'trf';
  const sinal = m.tipo === 'RECEITA' ? '+' : m.tipo === 'DESPESA' ? '-' : '';
  const sub = m.tipo === 'TRANSFERÊNCIA' ? `${esc(m.conta)} → ${esc(m.contaDestino)}` : `${esc(m.conta)} · ${esc(dataRel(m.data))}`;
  return `<li class="item clicavel ${m.estado === 'APAGADO' ? 'apagado' : ''}" data-mov="${esc(m.id)}">
    <div class="ico">${m.tipo === 'TRANSFERÊNCIA' ? '🔁' : esc(icone(m.categoria))}</div>
    <div class="info"><b>${esc(m.descricao || m.categoria)}</b><small>${esc(m.categoria)} · ${sub}</small></div>
    <div class="val ${cls} num">${sinal}${mt(m.valor)}</div></li>`;
}
let cacheMovs = {};
function ligarItens(raiz) {
  const lista = (S.painel && S.painel.ultimos) || [];
  lista.forEach((m) => (cacheMovs[m.id] = m));
  $$('[data-mov]', raiz).forEach((li) => (li.onclick = () => detalheMovimento(cacheMovs[li.dataset.mov])));
}

/* =========================== Movimentos =========================== */
async function viewMovimentos() {
  const c = $('#conteudo');
  const F = S.filtros;
  c.innerHTML = `
    <div class="filtros">
      <label class="campo"><select id="f-periodo">
        ${[['hoje', 'Hoje'], ['semana', 'Últimos 7 dias'], ['mes', 'Este mês'], ['mes_passado', 'Mês passado'], ['ano', 'Este ano'], ['tudo', 'Tudo']]
          .map(([v, n]) => `<option value="${v}" ${F.periodo === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label class="campo"><select id="f-tipo"><option value="">Todos os tipos</option>
        ${['RECEITA', 'DESPESA', 'TRANSFERÊNCIA'].map((t) => `<option ${F.tipo === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="campo busca"><input id="f-texto" type="search" placeholder="🔎 Procurar (descrição, categoria, conta)" value="${esc(F.texto)}"></label>
    </div>
    <label style="display:flex;gap:8px;align-items:center;font-size:13px;color:var(--texto-2);margin:0 4px 8px"><input type="checkbox" id="f-apagados" ${F.apagados ? 'checked' : ''}> Mostrar apagados (para restaurar)</label>
    <div class="cartao" id="resumo-mov"><div class="vazio">A carregar…</div></div>
    <div id="lista-mov"></div>`;
  const recarregar = () => { F.periodo = $('#f-periodo').value; F.tipo = $('#f-tipo').value; F.texto = $('#f-texto').value; F.apagados = $('#f-apagados').checked; carregarMovs(); };
  $('#f-periodo').onchange = recarregar; $('#f-tipo').onchange = recarregar; $('#f-apagados').onchange = recarregar;
  let tmr; $('#f-texto').oninput = () => { clearTimeout(tmr); tmr = setTimeout(recarregar, 400); };
  carregarMovs();
}
function intervalo(p) {
  const h = new Date(); const y = h.getFullYear(), m = h.getMonth();
  const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  switch (p) {
    case 'hoje': return { de: hojeISO(), ate: hojeISO() };
    case 'semana': return { de: iso(new Date(Date.now() - 6 * 86400000)), ate: hojeISO() };
    case 'mes_passado': return { de: iso(new Date(y, m - 1, 1)), ate: iso(new Date(y, m, 0)) };
    case 'ano': return { de: y + '-01-01', ate: y + '-12-31' };
    case 'tudo': return {};
    default: return { de: iso(new Date(y, m, 1)), ate: iso(new Date(y, m + 1, 0)) };
  }
}
async function carregarMovs() {
  const F = S.filtros;
  try {
    const lista = await api('movimentos', Object.assign({ tipo: F.tipo, texto: F.texto, apagados: F.apagados, limite: 500 }, intervalo(F.periodo)));
    if (S.aba !== 'movimentos') return;
    lista.forEach((m) => (cacheMovs[m.id] = m));
    const ativos = lista.filter((m) => m.estado !== 'APAGADO');
    const rec = ativos.filter((m) => m.tipo === 'RECEITA').reduce((s, m) => s + m.valor, 0);
    const des = ativos.filter((m) => m.tipo === 'DESPESA').reduce((s, m) => s + m.valor, 0);
    $('#resumo-mov').innerHTML = `<div class="linha-flex"><span>🟢 Receitas<br><b class="num">${mt(rec)}</b></span><span>🔴 Despesas<br><b class="num">${mt(des)}</b></span><span style="text-align:right">⚖️ Balanço<br><b class="num">${mt(rec - des)}</b></span></div>`;
    if (!lista.length) { $('#lista-mov').innerHTML = '<div class="cartao vazio">Nenhum movimento encontrado.</div>'; return; }
    const grupos = {};
    lista.forEach((m) => (grupos[m.data] = grupos[m.data] || []).push(m));
    $('#lista-mov').innerHTML = Object.keys(grupos).map((d) => `<div class="data-grupo">${esc(dataRel(d))}</div><div class="cartao" style="padding:4px 14px"><ul class="lista">${grupos[d].map(itemMov).join('')}</ul></div>`).join('');
    $$('[data-mov]', $('#lista-mov')).forEach((li) => (li.onclick = () => detalheMovimento(cacheMovs[li.dataset.mov])));
  } catch (e) { $('#resumo-mov').innerHTML = `<div class="alerta alto">${esc(e.message)}</div>`; }
}

/* =========================== Modais =========================== */
function abrirFolha(html) {
  fecharFolha();
  const f = document.createElement('div');
  f.className = 'fundo-modal';
  f.innerHTML = `<div class="folha" role="dialog" aria-modal="true"><div class="pega"></div>${html}</div>`;
  f.addEventListener('click', (e) => { if (e.target === f) fecharFolha(); });
  document.body.appendChild(f);
  document.body.style.overflow = 'hidden';
  return f.firstElementChild;
}
function fecharFolha() { $$('.fundo-modal').forEach((e) => e.remove()); document.body.style.overflow = ''; }

/** Confirmação obrigatória antes de ações destrutivas. */
function confirmar(titulo, texto, rotuloBtn, perigo) {
  return new Promise((res) => {
    const f = abrirFolha(`<h3>${esc(titulo)}</h3><p style="color:var(--texto-2);line-height:1.5;white-space:pre-line">${esc(texto)}</p>
      <div class="grupo-btn"><button class="btn contorno" id="c-nao">Cancelar</button><button class="btn ${perigo ? 'perigo' : ''}" id="c-sim">${esc(rotuloBtn || 'Confirmar')}</button></div>`);
    $('#c-nao', f).onclick = () => { fecharFolha(); res(false); };
    $('#c-sim', f).onclick = () => { fecharFolha(); res(true); };
  });
}

function opcoes(lista, sel) { return lista.map((v) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(v)}</option>`).join(''); }
function contasNomes() { return ((S.painel && S.painel.contas) || []).map((c) => c.nome); }
function catsDe(tipo) { return ((S.painel && S.painel.categorias) || []).filter((c) => c.tipo === tipo).map((c) => c.nome); }

function modalMovimento(m) {
  const edicao = !!m;
  let tipo = m ? m.tipo : 'DESPESA';
  const f = abrirFolha(`<h3>${edicao ? 'Editar movimento' : 'Novo movimento'}</h3>
    <div class="tipos">${['RECEITA', 'DESPESA', 'TRANSFERÊNCIA'].map((t) => `<button type="button" data-tipo="${t}" ${edicao ? 'disabled' : ''}>${t === 'RECEITA' ? '🟢 Receita' : t === 'DESPESA' ? '🔴 Despesa' : '🔁 Transferir'}</button>`).join('')}</div>
    <form id="form-mov">
      <label class="campo"><span>Valor (MT)</span><input name="valor" type="text" inputmode="decimal" required placeholder="0,00" value="${m ? esc(String(m.valor).replace('.', ',')) : ''}"></label>
      <div class="linha-campos">
        <label class="campo" id="campo-cat"><span>Categoria</span><select name="categoria"></select></label>
        <label class="campo"><span>Data</span><input name="data" type="date" required value="${esc(m ? m.data : hojeISO())}" max="${hojeISO()}"></label>
      </div>
      <div class="linha-campos">
        <label class="campo"><span id="rot-conta">Conta</span><select name="conta">${opcoes(contasNomes(), m ? m.conta : (contasNomes()[0] || ''))}</select></label>
        <label class="campo" id="campo-destino"><span>Para a conta</span><select name="contaDestino">${opcoes(contasNomes(), m ? m.contaDestino : contasNomes()[1])}</select></label>
      </div>
      <label class="campo"><span>Descrição (opcional)</span><input name="descricao" maxlength="200" placeholder="Ex.: Mercado do Zimpeto" value="${esc(m ? m.descricao : '')}"></label>
      <button class="btn dourado" type="submit">${edicao ? 'Guardar alterações' : 'Registar'}</button>
    </form>`);
  const atualizarTipo = () => {
    $$('.tipos button', f).forEach((b) => b.classList.toggle('ativo', b.dataset.tipo === tipo));
    $('#campo-destino', f).classList.toggle('oculto', tipo !== 'TRANSFERÊNCIA');
    $('#campo-cat', f).classList.toggle('oculto', tipo === 'TRANSFERÊNCIA');
    $('#rot-conta', f).textContent = tipo === 'TRANSFERÊNCIA' ? 'Da conta' : 'Conta';
    $('[name=categoria]', f).innerHTML = opcoes(catsDe(tipo), m ? m.categoria : (tipo === 'DESPESA' ? 'Alimentação' : 'Salário'));
  };
  $$('.tipos button', f).forEach((b) => (b.onclick = () => { tipo = b.dataset.tipo; atualizarTipo(); }));
  atualizarTipo();
  setTimeout(() => $('[name=valor]', f).focus(), 150);
  $('#form-mov', f).onsubmit = async (ev) => {
    ev.preventDefault();
    const d = Object.fromEntries(new FormData(ev.target));
    d.valor = lerValor(d.valor);
    if (!(d.valor > 0)) { toast('Indica um valor válido.', true); return; }
    d.tipo = tipo;
    const btn = ev.target.querySelector('button[type=submit]'); btn.disabled = true;
    try {
      if (edicao) { d.id = m.id; delete d.contaDestino; await api('editar', d); toast('✅ Alterações guardadas'); }
      else {
        try { await api('registar', d); }
        catch (e) {
          if (!e.duplicado) throw e;
          if (!(await confirmar('Possível duplicado', e.message + '\n\nQueres registar mesmo assim?', 'Registar na mesma'))) { btn.disabled = false; return; }
          d.forcar = true; await api('registar', d);
        }
        toast('✅ ' + (tipo === 'RECEITA' ? 'Receita' : tipo === 'DESPESA' ? 'Despesa' : 'Transferência') + ' registada');
      }
      fecharFolha();
      await carregarPainel(true);
      if (S.aba === 'movimentos') carregarMovs();
    } catch (e) { toast(e.message, true); btn.disabled = false; }
  };
}
/** "1.500,50" → 1500.5 ; "25.000" → 25000 ; "25000.5" → 25000.5 */
function lerValor(s) {
  s = String(s || '').replace(/\s|mt|mzn/gi, '');
  if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (s.includes(',')) s = s.replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  return Math.round(Number(s) * 100) / 100;
}
function detalheMovimento(m) {
  if (!m) return;
  const apagado = m.estado === 'APAGADO';
  const f = abrirFolha(`<div class="detalhe"><h3>${m.tipo === 'TRANSFERÊNCIA' ? '🔁' : esc(icone(m.categoria))} ${esc(m.descricao || m.categoria)}</h3>
    <dl><dt>Tipo</dt><dd>${esc(m.tipo)}${apagado ? ' (APAGADO)' : ''}</dd><dt>Valor</dt><dd class="num">${mt(m.valor)}</dd>
    <dt>Categoria</dt><dd>${esc(m.categoria)}</dd><dt>Conta</dt><dd>${esc(m.conta)}${m.contaDestino ? ' → ' + esc(m.contaDestino) : ''}</dd>
    <dt>Data</dt><dd>${esc(dataPT(m.data))}</dd><dt>Origem</dt><dd>${esc(m.origem)}</dd><dt>Referência</dt><dd style="font-size:12px">${esc(m.id)}</dd></dl>
    <div class="grupo-btn">${apagado ? '<button class="btn" id="m-restaurar">↩️ Restaurar</button>'
      : `${m.tipo !== 'TRANSFERÊNCIA' ? '<button class="btn contorno" id="m-editar">✏️ Editar</button>' : ''}<button class="btn perigo" id="m-apagar">🗑️ Apagar</button>`}</div></div>`);
  if ($('#m-editar', f)) $('#m-editar', f).onclick = () => modalMovimento(m);
  if ($('#m-apagar', f)) $('#m-apagar', f).onclick = async () => {
    if (!(await confirmar('Apagar movimento?', `${m.tipo} de ${mt(m.valor)} · ${m.categoria}\n${dataPT(m.data)}\n\nO saldo será recalculado. Podes restaurar depois em Histórico → "Mostrar apagados".`, 'Apagar', true))) return;
    try { await api('apagar', { id: m.id, confirmar: true }); toast('🗑️ Movimento apagado'); await carregarPainel(true); if (S.aba === 'movimentos') carregarMovs(); }
    catch (e) { toast(e.message, true); }
  };
  if ($('#m-restaurar', f)) $('#m-restaurar', f).onclick = async () => {
    try { await api('restaurar', { id: m.id }); fecharFolha(); toast('↩️ Restaurado'); await carregarPainel(true); if (S.aba === 'movimentos') carregarMovs(); }
    catch (e) { toast(e.message, true); }
  };
}

/** Formulário genérico numa folha. campos: [{nome, rotulo, tipo, opcoes, valor, obrigatorio, dica}] */
function formFolha(titulo, campos, enviar, rotuloBtn) {
  const f = abrirFolha(`<h3>${esc(titulo)}</h3><form id="ff">${campos.map((c) => `<label class="campo"><span>${esc(c.rotulo)}</span>${
    c.tipo === 'select' ? `<select name="${c.nome}">${opcoes(c.opcoes, c.valor)}</select>`
      : `<input name="${c.nome}" type="${c.tipo || 'text'}" ${c.tipo === 'valor' ? 'inputmode="decimal"' : ''} ${c.obrigatorio ? 'required' : ''} placeholder="${esc(c.dica || '')}" value="${esc(c.valor || '')}" ${c.min ? 'min="' + c.min + '"' : ''} ${c.max ? 'max="' + c.max + '"' : ''}>`}</label>`).join('')}
    <button class="btn dourado" type="submit">${esc(rotuloBtn || 'Guardar')}</button></form>`);
  $$('input[type=valor]', f).forEach((i) => i.setAttribute('type', 'text'));
  $('#ff', f).onsubmit = async (ev) => {
    ev.preventDefault();
    const d = Object.fromEntries(new FormData(ev.target));
    campos.filter((c) => c.tipo === 'valor').forEach((c) => (d[c.nome] = lerValor(d[c.nome])));
    const btn = ev.target.querySelector('button'); btn.disabled = true;
    try { await enviar(d); fecharFolha(); } catch (e) { toast(e.message, true); btn.disabled = false; }
  };
  return f;
}

/* =========================== Assistente =========================== */
const EXEMPLOS = ['Quanto tenho disponível?', 'Gastei 300 MT em alimentação', 'Recebi 25.000 MT de salário', 'Quanto gastei este mês?', 'Mostra as minhas dívidas', 'Quero poupar 10.000 MT', 'Relatório do mês', 'Ajuda'];
function viewAssistente() {
  const c = $('#conteudo');
  if (!S.chat.length) S.chat.push({ de: 'ia', t: '👋 Olá! Sou o *POTE DA RIQUEZA AI*.\nEscreve como falas: _"Gastei 300 MT em alimentação"_ ou _"Quanto tenho disponível?"_\n\n🔒 Nunca te vou pedir PIN, senhas ou códigos bancários.' });
  c.innerHTML = `<div class="chat"><div class="mensagens" id="msgs"></div><div class="chips" id="chips"></div>
    <form class="compor" id="compor"><input id="txt" autocomplete="off" enterkeyhint="send" maxlength="1000" placeholder="Escreve uma operação ou pergunta…" aria-label="Mensagem"><button aria-label="Enviar">➤</button></form></div>`;
  desenharChat();
  $('#compor').onsubmit = (e) => { e.preventDefault(); enviarMsg($('#txt').value); };
}
function desenharChat(pendente) {
  const box = $('#msgs'); if (!box) return;
  box.innerHTML = S.chat.slice(-60).map((m) => `<div class="msg ${m.de}">${formatarMsg(m.t)}</div>`).join('') + (pendente ? '<div class="msg ia pensando">A pensar…</div>' : '');
  box.scrollTop = box.scrollHeight;
  const ultima = S.chat[S.chat.length - 1];
  const aConfirmar = ultima && ultima.confirmar;
  const chips = aConfirmar ? ['✅ SIM', '❌ NÃO'] : EXEMPLOS;
  $('#chips').innerHTML = chips.map((t) => `<button type="button" class="${t.includes('SIM') ? 'sim' : t.includes('NÃO') ? 'nao' : ''}">${esc(t)}</button>`).join('') +
    (!aConfirmar && S.chat.length > 1 ? '<button type="button" class="nao" id="limpar-chat">🗑️ Limpar conversa</button>' : '');
  $$('#chips button:not(#limpar-chat)').forEach((b) => (b.onclick = () => enviarMsg(b.textContent.replace(/^[✅❌]\s*/, ''))));
  const lc = $('#limpar-chat');
  if (lc) lc.onclick = async () => {
    // Só limpa as mensagens guardadas neste telemóvel; os movimentos registados ficam como estão.
    if (!(await confirmar('Limpar conversa?', 'Limpa as mensagens do Assistente neste telemóvel.\n\nOs movimentos já registados NÃO são apagados (para isso usa o Histórico).', 'Limpar', true))) return;
    S.chat = []; LS.del('chat'); viewAssistente();
  };
}
async function enviarMsg(t) {
  t = String(t || '').trim(); if (!t) return;
  $('#txt').value = '';
  S.chat.push({ de: 'eu', t });
  desenharChat(true);
  try {
    const r = await api('mensagem', { texto: t }, true);
    S.chat.push({ de: 'ia', t: r.resposta, confirmar: r.acao === 'confirmar' });
    if (['registado', 'apagado'].includes(r.acao)) carregarPainel(true);
  } catch (e) { S.chat.push({ de: 'ia', t: '❌ ' + e.message }); }
  LS.set('chat', S.chat.slice(-60));
  desenharChat();
}

/* =========================== Planear =========================== */
function viewPlanear() {
  const c = $('#conteudo');
  const segs = [['orcamento', '📊 Orçamento'], ['metas', '🎯 Metas'], ['dividas', '📄 Dívidas'], ['recorrentes', '🔄 Recorrentes']];
  c.innerHTML = `<div class="segmentos">${segs.map(([id, n]) => `<button data-seg="${id}" class="${S.planAba === id ? 'ativo' : ''}">${n}</button>`).join('')}</div><div id="plano"><div class="vazio">A carregar…</div></div>`;
  $$('[data-seg]', c).forEach((b) => (b.onclick = () => { S.planAba = b.dataset.seg; viewPlanear(); }));
  ({ orcamento: planOrcamento, metas: planMetas, dividas: planDividas, recorrentes: planRecorrentes })[S.planAba]();
}
async function planOrcamento() {
  const lista = await api('orcamento').catch((e) => (toast(e.message, true), []));
  const total = lista.reduce((s, o) => s + o.limite, 0), gasto = lista.reduce((s, o) => s + o.gasto, 0);
  $('#plano').innerHTML = `<div class="secao-titulo"><h3>Orçamento deste mês</h3><button id="add">+ Definir</button></div>
    ${lista.length ? `<div class="cartao linha-flex"><span>Limite total<br><b class="num">${mt(total)}</b></span><span style="text-align:right">Gasto<br><b class="num">${mt(gasto)}</b></span></div>
    <div class="cartao">${lista.map((o) => barraOrc(o) + `<div style="text-align:right;margin:-6px 0 12px"><button class="btn contorno pequeno" data-apagar="${esc(o.categoria)}">Remover</button></div>`).join('')}</div>`
      : '<div class="cartao vazio">Define limites mensais por categoria para receberes alertas quando estiveres perto de ultrapassar.<br><br>💬 Também podes escrever ao assistente: <em>"Orçamento de 5.000 MT para alimentação"</em></div>'}`;
  $('#add').onclick = () => formFolha('Definir orçamento mensal', [
    { nome: 'categoria', rotulo: 'Categoria', tipo: 'select', opcoes: catsDe('DESPESA'), valor: 'Alimentação' },
    { nome: 'limite', rotulo: 'Limite mensal (MT)', tipo: 'valor', obrigatorio: true, dica: '5.000' }
  ], async (d) => { await api('definirOrcamento', d); toast('📊 Orçamento definido'); planOrcamento(); carregarPainel(true); });
  $$('[data-apagar]').forEach((b) => (b.onclick = async () => {
    if (!(await confirmar('Remover orçamento?', 'Remover o limite de ' + b.dataset.apagar + ' deste mês?', 'Remover', true))) return;
    try { await api('apagarOrcamento', { mes: lista[0].mes, categoria: b.dataset.apagar, confirmar: true }); planOrcamento(); } catch (e) { toast(e.message, true); }
  }));
}
async function planMetas() {
  const lista = await api('metas').catch((e) => (toast(e.message, true), []));
  const ativas = lista.filter((m) => m.estado === 'ATIVA'), outras = lista.filter((m) => m.estado !== 'ATIVA');
  $('#plano').innerHTML = `<div class="secao-titulo"><h3>Metas de poupança</h3><button id="add">+ Nova meta</button></div>
    ${ativas.length ? ativas.map((m) => `<div class="cartao">${barraMeta(m)}<div class="grupo-btn"><button class="btn pequeno" data-guardar="${esc(m.id)}">🐷 Guardar dinheiro</button><button class="btn contorno pequeno" data-cancelar="${esc(m.id)}">Cancelar meta</button></div></div>`).join('')
      : '<div class="cartao vazio">Cria uma meta: telemóvel, propinas, casa, emergência…<br><br>💬 <em>"Quero poupar 10.000 MT para propinas até março"</em></div>'}
    ${outras.length ? `<div class="secao-titulo"><h3>Concluídas / canceladas</h3></div><div class="cartao"><ul class="lista">${outras.map((m) => `<li class="item"><div class="ico">${m.estado === 'CONCLUÍDA' ? '🏆' : '✖️'}</div><div class="info"><b>${esc(m.nome)}</b><small>${esc(m.estado)}</small></div><div class="val num">${mt(m.atual)}</div></li>`).join('')}</ul></div>` : ''}`;
  $('#add').onclick = () => formFolha('Nova meta de poupança', [
    { nome: 'nome', rotulo: 'Nome da meta', obrigatorio: true, dica: 'Ex.: Fundo de emergência' },
    { nome: 'alvo', rotulo: 'Valor a atingir (MT)', tipo: 'valor', obrigatorio: true, dica: '10.000' },
    { nome: 'prazo', rotulo: 'Prazo (opcional)', tipo: 'date', min: hojeISO() }
  ], async (d) => { await api('criarMeta', d); toast('🎯 Meta criada'); planMetas(); carregarPainel(true); });
  $$('[data-guardar]').forEach((b) => (b.onclick = () => formFolha('Guardar dinheiro na meta', [
    { nome: 'valor', rotulo: 'Valor (MT)', tipo: 'valor', obrigatorio: true },
    { nome: 'conta', rotulo: 'Sai da conta (vai para a conta Poupança)', tipo: 'select', opcoes: contasNomes(), valor: contasNomes()[0] }
  ], async (d) => { d.meta = b.dataset.guardar; const r = await api('contribuirMeta', d); toast(r.concluida ? '🏆 Meta concluída!' : '🐷 Guardado'); planMetas(); carregarPainel(true); })));
  $$('[data-cancelar]').forEach((b) => (b.onclick = async () => {
    if (!(await confirmar('Cancelar meta?', 'O valor já guardado continua na conta Poupança.', 'Cancelar meta', true))) return;
    try { await api('atualizarMeta', { id: b.dataset.cancelar, estado: 'CANCELADA', confirmar: true }); planMetas(); } catch (e) { toast(e.message, true); }
  }));
}
async function planDividas() {
  const lista = await api('dividas').catch((e) => (toast(e.message, true), []));
  const ab = lista.filter((d) => d.estado === 'ABERTA');
  const bloco = (tipo, titulo) => {
    const l = ab.filter((d) => d.tipo === tipo);
    if (!l.length) return '';
    return `<div class="secao-titulo"><h3>${titulo} · ${mt(l.reduce((s, d) => s + d.restante, 0))}</h3></div>${l.map((d) => `
      <div class="cartao"><div class="linha-flex"><b>${tipo === 'DEVO' ? '📄' : '📥'} ${esc(d.pessoa)}</b><b class="num">${mt(d.restante)}</b></div>
      <div class="progresso"><i style="width:${d.total ? Math.round(d.pago / d.total * 100) : 0}%"></i></div>
      <div class="linha-flex"><span>Pago ${mt(d.pago)} de ${mt(d.total)}</span><span>${d.vencimento ? 'vence ' + esc(dataPT(d.vencimento)) : ''}</span></div>
      ${d.descricao ? `<div style="font-size:12px;color:var(--texto-2);margin-top:6px">${esc(d.descricao)}</div>` : ''}
      <div class="grupo-btn" style="margin-top:10px"><button class="btn pequeno" data-pagar="${esc(d.id)}">${tipo === 'DEVO' ? '💸 Pagar' : '📥 Recebi'}</button><button class="btn contorno pequeno" data-cancelar="${esc(d.id)}">Cancelar</button></div></div>`).join('')}`;
  };
  $('#plano').innerHTML = `<div class="secao-titulo"><h3>Dívidas e valores a receber</h3><button id="add">+ Registar</button></div>
    ${ab.length ? bloco('DEVO', 'Eu devo') + bloco('A RECEBER', 'A receber') : '<div class="cartao vazio">🎉 Sem dívidas em aberto.<br><br>💬 <em>"Devo 3.000 MT ao Carlos"</em> ou <em>"Emprestei 500 MT à Ana"</em></div>'}`;
  $('#add').onclick = () => formFolha('Registar dívida', [
    { nome: 'tipo', rotulo: 'Tipo', tipo: 'select', opcoes: ['DEVO', 'A RECEBER'], valor: 'DEVO' },
    { nome: 'pessoa', rotulo: 'Pessoa ou entidade', obrigatorio: true, dica: 'Ex.: Carlos, Banco, Xitique' },
    { nome: 'valor', rotulo: 'Valor (MT)', tipo: 'valor', obrigatorio: true },
    { nome: 'vencimento', rotulo: 'Data limite (opcional)', tipo: 'date' },
    { nome: 'descricao', rotulo: 'Nota (opcional)' }
  ], async (d) => { await api('registarDivida', d); toast('✅ Registado'); planDividas(); carregarPainel(true); });
  $$('[data-pagar]').forEach((b) => (b.onclick = () => {
    const d = ab.find((x) => x.id === b.dataset.pagar);
    formFolha(d.tipo === 'DEVO' ? 'Pagar a ' + d.pessoa : 'Recebi de ' + d.pessoa, [
      { nome: 'valor', rotulo: 'Valor (MT) — em falta ' + mt(d.restante), tipo: 'valor', obrigatorio: true, valor: String(d.restante).replace('.', ',') },
      { nome: 'conta', rotulo: d.tipo === 'DEVO' ? 'Pago a partir da conta' : 'Recebido na conta', tipo: 'select', opcoes: contasNomes(), valor: contasNomes()[0] }
    ], async (x) => { x.divida = d.id; const r = await api('pagarDivida', x); toast(r.restante > 0 ? 'Falta ' + mt(r.restante) : '🎉 Liquidada!'); planDividas(); carregarPainel(true); }, 'Confirmar');
  }));
  $$('[data-cancelar]').forEach((b) => (b.onclick = async () => {
    if (!(await confirmar('Cancelar dívida?', 'Marca a dívida como cancelada (perdoada ou registada por engano). Não cria movimentos.', 'Cancelar dívida', true))) return;
    try { await api('cancelarDivida', { id: b.dataset.cancelar, confirmar: true }); planDividas(); carregarPainel(true); } catch (e) { toast(e.message, true); }
  }));
}
async function planRecorrentes() {
  const lista = await api('recorrentes').catch((e) => (toast(e.message, true), []));
  $('#plano').innerHTML = `<div class="secao-titulo"><h3>Movimentos recorrentes</h3><button id="add">+ Novo</button></div>
    <p style="font-size:13px;color:var(--texto-2);margin:0 4px 10px">Lançados automaticamente uma vez por mês (verificação diária às 06h).</p>
    ${lista.length ? `<div class="cartao"><ul class="lista">${lista.map((r) => `<li class="item"><div class="ico">${r.tipo === 'RECEITA' ? '🟢' : '🔴'}</div>
      <div class="info"><b>${esc(r.descricao)}</b><small>Dia ${r.dia} · ${esc(r.categoria)} · ${esc(r.conta)}${r.ultimo ? ' · último ' + esc(dataPT(r.ultimo)) : ''}</small></div>
      <div style="text-align:right"><div class="val num">${mt(r.valor)}</div><button class="btn contorno pequeno" style="margin-top:4px" data-alternar="${esc(r.id)}" data-ativa="${r.ativa}">${r.ativa ? 'Pausar' : 'Ativar'}</button></div></li>`).join('')}</ul></div>`
      : '<div class="cartao vazio">Ex.: renda, propinas, salário, internet.<br><br>💬 <em>"Todo dia 5 pago 3.000 MT de renda"</em></div>'}`;
  $('#add').onclick = () => {
    const f = formFolha('Novo recorrente', [
      { nome: 'tipo', rotulo: 'Tipo', tipo: 'select', opcoes: ['DESPESA', 'RECEITA'], valor: 'DESPESA' },
      { nome: 'descricao', rotulo: 'Descrição', obrigatorio: true, dica: 'Ex.: Renda da casa' },
      { nome: 'valor', rotulo: 'Valor (MT)', tipo: 'valor', obrigatorio: true },
      { nome: 'categoria', rotulo: 'Categoria', tipo: 'select', opcoes: catsDe('DESPESA'), valor: 'Renda' },
      { nome: 'conta', rotulo: 'Conta', tipo: 'select', opcoes: contasNomes(), valor: contasNomes()[0] },
      { nome: 'dia', rotulo: 'Dia do mês (1–31)', tipo: 'number', obrigatorio: true, min: 1, max: 31, valor: '5' }
    ], async (d) => { await api('criarRecorrente', d); toast('🔄 Recorrente criado'); planRecorrentes(); });
    $('[name=tipo]', f).onchange = (e) => { $('[name=categoria]', f).innerHTML = opcoes(catsDe(e.target.value)); };
  };
  $$('[data-alternar]').forEach((b) => (b.onclick = async () => {
    try { await api('atualizarRecorrente', { id: b.dataset.alternar, ativa: b.dataset.ativa !== 'true' }); planRecorrentes(); } catch (e) { toast(e.message, true); }
  }));
}

/* =========================== Mais =========================== */
function viewMais() {
  const itens = [
    ['📈', 'Relatórios e exportação', 'Resumo, PDF, Excel e CSV', subRelatorios],
    ['🏦', 'Contas', 'Carteira, M-Pesa, e-Mola, Banco…', subContas],
    ['⚙️', 'Configurações', 'Alertas, IA, conta padrão', subConfig],
    ['🔒', 'Segurança', 'Senha, sessões, auditoria', subSeguranca],
    ['💾', 'Backups', 'Cópias de segurança e recuperação', subBackups],
    ['📲', 'Instalar no telemóvel', 'Ícone no ecrã principal', subInstalar],
    ['ℹ️', 'Sobre', 'POTE DA RIQUEZA AI', subSobre]
  ];
  $('#conteudo').innerHTML = `<div class="cartao menu-mais"><ul class="lista">${itens.map(([i, t, s], k) => `<li class="item" data-k="${k}"><div class="ico">${i}</div><div class="info"><b>${t}</b><small>${s}</small></div><span class="seta">›</span></li>`).join('')}</ul></div>
    <button class="btn contorno" id="btn-sair" style="margin-top:8px">🚪 Terminar sessão</button>`;
  $$('[data-k]').forEach((li) => (li.onclick = () => itens[li.dataset.k][3]()));
  $('#btn-sair').onclick = async () => { if (await confirmar('Terminar sessão?', 'Vais precisar da senha para voltar a entrar neste aparelho.', 'Sair')) sair(); };
}
function cabecalhoSub(titulo) {
  return `<button class="btn contorno pequeno" id="voltar" style="margin-bottom:12px">‹ Voltar</button><h2 style="margin:0 0 12px;font-size:20px">${esc(titulo)}</h2>`;
}
function ligarVoltar() { $('#voltar').onclick = () => viewMais(); }

async function subRelatorios() {
  const c = $('#conteudo');
  c.innerHTML = cabecalhoSub('Relatórios') + `<div class="segmentos" id="per">${[['mes', 'Este mês'], ['mes_passado', 'Mês passado'], ['ano', 'Este ano']].map(([v, n], i) => `<button data-p="${v}" class="${i === 0 ? 'ativo' : ''}">${n}</button>`).join('')}</div>
    <div id="rel" style="margin-top:12px"><div class="vazio">A carregar…</div></div>
    <div class="secao-titulo"><h3>Exportar</h3></div>
    <div class="cartao"><div class="grupo-btn"><button class="btn" data-exp="pdf">📄 PDF</button><button class="btn" data-exp="xlsx">📊 Excel</button><button class="btn" data-exp="csv">🧾 CSV</button></div>
    <p style="font-size:12px;color:var(--texto-2);margin:10px 0 0">PDF e Excel ficam guardados no teu Google Drive (pasta "POTE DA RIQUEZA AI — Exportações"). O CSV é descarregado para o telemóvel.</p></div>`;
  ligarVoltar();
  const carregar = async (p) => {
    try {
      const r = await api('resumo', { periodo: p });
      const cats = Object.entries(r.porCategoria).sort((a, b) => b[1] - a[1]);
      const taxa = r.receitas > 0 ? Math.round((r.receitas - r.despesas) / r.receitas * 100) : 0;
      $('#rel').innerHTML = `<div class="cartao"><div class="linha-flex"><span>🟢 Receitas<br><b class="num">${mt(r.receitas)}</b></span><span>🔴 Despesas<br><b class="num">${mt(r.despesas)}</b></span><span style="text-align:right">⚖️ Balanço<br><b class="num">${mt(r.saldo)}</b></span></div>
        <div class="linha-flex" style="margin-top:12px"><span>🐷 Taxa de poupança</span><b>${taxa}%</b></div></div>
        ${cats.length ? `<div class="cartao"><h4>Despesas por categoria</h4><div class="grafico-cat">${donut(cats, r.despesas)}<ul class="legenda">${cats.slice(0, 8).map(([k, v], i) => `<li><i style="background:${CORES[i % CORES.length]}"></i><span>${esc(k)}</span><b class="num">${Math.round(v / (r.despesas || 1) * 100)}%</b></li>`).join('')}</ul></div></div>` : ''}
        ${r.maioresDespesas.length ? `<div class="cartao"><h4>Maiores despesas</h4><ul class="lista">${r.maioresDespesas.map((m) => `<li class="item"><div class="ico">${esc(icone(m.categoria))}</div><div class="info"><b>${esc(m.descricao || m.categoria)}</b><small>${esc(dataPT(m.data))}</small></div><div class="val des num">${mt(m.valor)}</div></li>`).join('')}</ul></div>` : ''}`;
    } catch (e) { $('#rel').innerHTML = `<div class="alerta alto">${esc(e.message)}</div>`; }
  };
  $$('#per button').forEach((b) => (b.onclick = () => { $$('#per button').forEach((x) => x.classList.toggle('ativo', x === b)); carregar(b.dataset.p); }));
  carregar('mes');
  $$('[data-exp]').forEach((b) => (b.onclick = async () => {
    const formato = b.dataset.exp;
    b.disabled = true;
    try {
      const r = await api('exportar', { formato });
      if (formato === 'csv') {
        const url = URL.createObjectURL(new Blob([r.conteudo], { type: 'text/csv;charset=utf-8' }));
        const a = document.createElement('a'); a.href = url; a.download = r.nome; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        toast('🧾 CSV descarregado');
      } else {
        toast('✅ Ficheiro criado no Google Drive');
        abrirFolha(`<h3>Exportação pronta</h3><p>${esc(r.nome)}</p><a class="btn dourado" href="${esc(r.url)}" target="_blank" rel="noopener">Abrir no Google Drive</a>`);
      }
    } catch (e) { toast(e.message, true); }
    b.disabled = false;
  }));
}
async function subContas() {
  const c = $('#conteudo');
  c.innerHTML = cabecalhoSub('Contas') + '<div class="vazio">A carregar…</div>';
  ligarVoltar();
  try {
    const s = await api('contas');
    c.innerHTML = cabecalhoSub('Contas') + `<div class="cartao"><div class="linha-flex"><span>Disponível</span><b class="num" style="font-size:18px">${mt(s.disponivel ?? s.total)}</b></div>${s.poupanca ? `<div class="linha-flex" style="margin-top:6px"><span>🐷 Poupança</span><b class="num">${mt(s.poupanca)}</b></div><div class="linha-flex" style="margin-top:6px"><span>Total</span><b class="num">${mt(s.total)}</b></div>` : ''}</div>
      <div class="cartao"><ul class="lista">${s.contas.map((x) => `<li class="item"><div class="ico">${x.tipo === 'Banco' ? '🏦' : x.tipo === 'Carteira Móvel' ? '📱' : x.tipo === 'Poupança' ? '🐷' : '💵'}</div>
        <div class="info"><b>${esc(x.nome)}${x.ativa ? '' : ' (inativa)'}</b><small>${esc(x.tipo)}</small></div>
        <div style="text-align:right"><div class="val num ${x.saldo < 0 ? 'des' : ''}">${mt(x.saldo)}</div><button class="btn contorno pequeno" style="margin-top:4px" data-conta="${esc(x.id)}">Ajustar</button></div></li>`).join('')}</ul></div>
      <button class="btn dourado" id="nova-conta">+ Nova conta</button>
      <p style="font-size:12px;color:var(--texto-2)">💡 Define o <b>saldo inicial</b> de cada conta igual ao que tens hoje. Depois, todos os movimentos atualizam o saldo automaticamente.</p>`;
    ligarVoltar();
    $('#nova-conta').onclick = () => formFolha('Nova conta', [
      { nome: 'nome', rotulo: 'Nome', obrigatorio: true, dica: 'Ex.: BCI, Xitique' },
      { nome: 'tipo', rotulo: 'Tipo', tipo: 'select', opcoes: ['Dinheiro', 'Carteira Móvel', 'Banco', 'Poupança', 'Outra'], valor: 'Banco' },
      { nome: 'saldoInicial', rotulo: 'Saldo atual (MT)', tipo: 'valor', valor: '0' }
    ], async (d) => { await api('criarConta', d); toast('🏦 Conta criada'); await carregarPainel(true); subContas(); });
    $$('[data-conta]').forEach((b) => (b.onclick = () => {
      const x = s.contas.find((k) => k.id === b.dataset.conta);
      formFolha('Ajustar ' + x.nome, [
        { nome: 'saldoInicial', rotulo: 'Saldo inicial (MT) — antes de todos os movimentos', tipo: 'valor', obrigatorio: true, dica: '0' },
        { nome: 'ativa', rotulo: 'Estado', tipo: 'select', opcoes: ['Ativa', 'Inativa'], valor: x.ativa ? 'Ativa' : 'Inativa' }
      ], async (d) => { await api('atualizarConta', { id: x.id, saldoInicial: d.saldoInicial, ativa: d.ativa === 'Ativa' }); toast('✅ Atualizado'); await carregarPainel(true); subContas(); });
    }));
  } catch (e) { toast(e.message, true); }
}
async function subConfig() {
  const c = $('#conteudo');
  c.innerHTML = cabecalhoSub('Configurações') + '<div class="vazio">A carregar…</div>';
  ligarVoltar();
  try {
    const cfg = await api('config');
    const campos = [
      ['CONTA_PADRAO', 'Conta padrão (quando não indicas a conta)', 'select', contasNomes()],
      ['GEMINI_ATIVO', 'Usar IA Gemini', 'select', ['SIM', 'NÃO']],
      ['GEMINI_MODELO', 'Modelo Gemini', 'text'],
      ['CONFIANCA_MINIMA', 'Pedir confirmação abaixo de (0 a 1)', 'text'],
      ['ALERTA_ORCAMENTO_PCT', 'Alerta de orçamento a partir de (%)', 'number'],
      ['ALERTA_SALDO_MINIMO', 'Alerta de saldo baixo (MT)', 'number'],
      ['ALERTA_DIVIDA_DIAS', 'Avisar dívidas a vencer em (dias)', 'number'],
      ['ALERTAS_EMAIL', 'Alertas diários por e-mail', 'select', ['SIM', 'NÃO']],
      ['BACKUP_MANTER', 'Número de backups a guardar', 'number']
    ];
    c.innerHTML = cabecalhoSub('Configurações') + `<div class="cartao">
      <div class="linha-flex" style="margin-bottom:8px"><span>IA Gemini</span><b>${cfg.geminiConfigurado ? '✅ chave configurada' : '⚠️ sem chave (só regras)'}</b></div>
      <div class="linha-flex" style="margin-bottom:8px"><span>Ponte WhatsApp (Android)</span><b>${cfg.ponteConfigurada ? '✅ token gerado' : '—'}</b></div>
      <div class="linha-flex" style="margin-bottom:8px"><span>WhatsApp oficial (Meta)</span><b>${cfg.metaConfigurada ? '✅ configurado' : '—'}</b></div>
      <div class="linha-flex"><span>Backups automáticos</span><b>${cfg.automatismos ? '✅ ativos' : '⚠️ por ativar'}</b></div>
      ${cfg.geminiConfigurado ? '<button class="btn contorno pequeno" id="testar-ia" style="margin-top:12px">Testar ligação à IA</button>' : ''}</div>
      <form class="cartao" id="form-cfg">${campos.map(([k, r, t, o]) => `<label class="campo"><span>${esc(r)}</span>${t === 'select' ? `<select name="${k}">${opcoes(o, String(cfg[k]))}</select>` : `<input name="${k}" type="${t}" value="${esc(cfg[k])}">`}</label>`).join('')}
      <button class="btn dourado">Guardar</button></form>
      <p style="font-size:12px;color:var(--texto-2)">As chaves secretas (Gemini, WhatsApp) só se alteram no menu da folha de cálculo — nunca passam pela app.</p>`;
    ligarVoltar();
    if ($('#testar-ia')) $('#testar-ia').onclick = async () => { const r = await api('testarGemini').catch((e) => ({ ok: false, msg: e.message })); toast((r.ok ? '✅ ' : '❌ ') + r.msg, !r.ok); };
    $('#form-cfg').onsubmit = async (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(ev.target));
      try {
        for (const k of Object.keys(d)) if (String(d[k]) !== String(cfg[k])) await api('guardarConfig', { chave: k, valor: d[k] });
        toast('✅ Configurações guardadas');
      } catch (e) { toast(e.message, true); }
    };
  } catch (e) { toast(e.message, true); }
}
async function subSeguranca() {
  const c = $('#conteudo');
  c.innerHTML = cabecalhoSub('Segurança') + `<div class="cartao"><h4>🔒 Boas práticas</h4><ul class="passos">
      <li>Esta senha é só desta app. <b>Nunca</b> uses o PIN do banco ou do M-Pesa.</li>
      <li>O agente nunca pede PIN, palavras-passe ou códigos SMS.</li>
      <li>Usa o 👁️ no topo para esconder valores em público.</li></ul></div>
    <button class="btn" id="alterar-senha">Alterar senha</button>
    <div class="secao-titulo"><h3>Registo de auditoria</h3></div><div class="cartao" id="aud"><div class="vazio">A carregar…</div></div>`;
  ligarVoltar();
  $('#alterar-senha').onclick = () => formFolha('Alterar senha', [
    { nome: 'atual', rotulo: 'Senha atual', tipo: 'password', obrigatorio: true },
    { nome: 'nova', rotulo: 'Nova senha (mín. 8 caracteres)', tipo: 'password', obrigatorio: true }
  ], async (d) => { await api('alterarSenha', d); toast('✅ Senha alterada. Entra de novo.'); sair(true); });
  try {
    const l = await api('auditoria', { limite: 60 });
    $('#aud').innerHTML = `<ul class="lista">${l.map((h) => `<li class="item"><div class="info"><b>${esc(h.acao)} · ${esc(h.entidade)}</b><small>${esc(h.data.replace('T', ' ').slice(0, 16))} · ${esc(h.origem)}<br>${esc(String(h.detalhes).slice(0, 140))}</small></div></li>`).join('')}</ul>`;
  } catch (e) { $('#aud').innerHTML = `<div class="alerta alto">${esc(e.message)}</div>`; }
}
async function subBackups() {
  const c = $('#conteudo');
  c.innerHTML = cabecalhoSub('Backups') + `<p style="font-size:14px;color:var(--texto-2)">Uma cópia completa da folha é guardada todos os dias às 06h no teu Google Drive.</p>
    <button class="btn dourado" id="bk-agora">💾 Fazer backup agora</button><div class="secao-titulo"><h3>Cópias disponíveis</h3></div><div class="cartao" id="bk"><div class="vazio">A carregar…</div></div>`;
  ligarVoltar();
  const carregar = async () => {
    try {
      const l = await api('backups');
      $('#bk').innerHTML = l.length ? `<ul class="lista">${l.map((b) => `<li class="item"><div class="ico">💾</div><div class="info"><b>${esc(b.nome)}</b><small>${esc(b.data.replace('T', ' '))}</small></div><button class="btn contorno pequeno" data-rest="${esc(b.id)}" data-nome="${esc(b.nome)}">Restaurar</button></li>`).join('')}</ul>` : '<div class="vazio">Ainda não há backups. Ativa os automatismos na folha ou faz um agora.</div>';
      $$('[data-rest]').forEach((b) => (b.onclick = async () => {
        if (!(await confirmar('Restaurar backup?', `Os dados atuais serão SUBSTITUÍDOS pelos do backup:\n${b.dataset.nome}\n\nAntes disso é feito automaticamente um backup do estado atual.`, 'Restaurar', true))) return;
        try { await api('restaurarBackup', { id: b.dataset.rest, confirmar: true }); toast('✅ Dados restaurados'); carregarPainel(true); } catch (e) { toast(e.message, true); }
      }));
    } catch (e) { $('#bk').innerHTML = `<div class="alerta alto">${esc(e.message)}</div>`; }
  };
  $('#bk-agora').onclick = async () => { try { await api('backupAgora'); toast('💾 Backup criado'); carregar(); } catch (e) { toast(e.message, true); } };
  carregar();
}
function subInstalar() {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const instalada = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  $('#conteudo').innerHTML = cabecalhoSub('Instalar no telemóvel') + (instalada ? '<div class="alerta medio">✅ A app já está instalada neste aparelho.</div>' : '') + `
    <div class="cartao"><h4>🤖 Android (Chrome)</h4>
      ${S.instalarEvento ? '<button class="btn dourado" id="instalar">📲 Instalar agora</button>' : ''}
      <ol class="passos"><li>Abre este endereço no <b>Chrome</b>.</li><li>Toca no menu <b>⋮</b> (canto superior direito).</li><li>Escolhe <b>Instalar aplicação</b> ou <b>Adicionar ao ecrã principal</b>.</li><li>Confirma. O ícone dourado aparece no ecrã.</li></ol></div>
    <div class="cartao"><h4>🍎 iPhone (Safari)</h4><ol class="passos"><li>Abre este endereço no <b>Safari</b> (no iPhone tem de ser o Safari).</li><li>Toca no botão <b>Partilhar</b> (quadrado com seta ↑).</li><li>Desliza e toca em <b>Adicionar ao ecrã principal</b>.</li><li>Toca em <b>Adicionar</b>.</li></ol>
      ${ios ? '<div class="alerta medio">Estás num iPhone/iPad — segue estes passos.</div>' : ''}</div>`;
  ligarVoltar();
  if ($('#instalar')) $('#instalar').onclick = async () => { S.instalarEvento.prompt(); await S.instalarEvento.userChoice; S.instalarEvento = null; subInstalar(); };
}
function subSobre() {
  $('#conteudo').innerHTML = cabecalhoSub('Sobre') + `<div class="cartao" style="text-align:center"><img src="icons/icon-192.png" alt="" width="80" height="80" style="border-radius:20px">
    <h3 style="margin:10px 0 4px">POTE DA RIQUEZA AI</h3><p style="color:var(--dourado);margin:0 0 10px"><i>O teu dinheiro, o teu controlo, a tua riqueza.</i></p>
    <p style="font-size:13px;color:var(--texto-2);line-height:1.6">Versão 1.0.0 · Moçambique · MZN · Africa/Maputo<br>Dados guardados na tua própria conta Google (Google Sheets).<br>A IA só interpreta mensagens — todos os cálculos são feitos pelo sistema.</p></div>`;
  ligarVoltar();
}

/* =========================== Demonstração =========================== */
const Demo = (() => {
  const h = new Date();
  const d = (n) => { const x = new Date(h.getTime() - n * 86400000); return new Date(x.getTime() - x.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const ym = (k) => { const x = new Date(h.getFullYear(), h.getMonth() - k, 15); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0'); };
  const movs = [
    { id: 'RC-1', data: d(0), tipo: 'RECEITA', valor: 25000, categoria: 'Salário', conta: 'Banco', contaDestino: '', descricao: 'Salário de ' + nomeMes(ym(0)), origem: 'WHATSAPP', estado: 'ATIVO' },
    { id: 'DP-1', data: d(0), tipo: 'DESPESA', valor: 300, categoria: 'Alimentação', conta: 'Carteira', contaDestino: '', descricao: 'Pão e leite', origem: 'APP', estado: 'ATIVO' },
    { id: 'DP-2', data: d(1), tipo: 'DESPESA', valor: 1500, categoria: 'Eletricidade', conta: 'M-Pesa', contaDestino: '', descricao: 'Credelec', origem: 'WHATSAPP', estado: 'ATIVO' },
    { id: 'TR-1', data: d(1), tipo: 'TRANSFERÊNCIA', valor: 3000, categoria: 'Transferência', conta: 'Banco', contaDestino: 'M-Pesa', descricao: 'Carregar M-Pesa', origem: 'APP', estado: 'ATIVO' },
    { id: 'DP-3', data: d(2), tipo: 'DESPESA', valor: 4200, categoria: 'Alimentação', conta: 'Banco', contaDestino: '', descricao: 'Supermercado', origem: 'APP', estado: 'ATIVO' },
    { id: 'DP-4', data: d(3), tipo: 'DESPESA', valor: 600, categoria: 'Transporte', conta: 'Carteira', contaDestino: '', descricao: 'Chapa da semana', origem: 'WHATSAPP', estado: 'ATIVO' },
    { id: 'DP-5', data: d(4), tipo: 'DESPESA', valor: 450, categoria: 'Comunicações', conta: 'M-Pesa', contaDestino: '', descricao: 'Megas', origem: 'APP', estado: 'ATIVO' },
    { id: 'DP-6', data: d(5), tipo: 'DESPESA', valor: 1000, categoria: 'Igreja e Doações', conta: 'Carteira', contaDestino: '', descricao: 'Dízimo', origem: 'APP', estado: 'ATIVO' }
  ];
  const cats = [['Salário', 'RECEITA', '💼'], ['Negócio', 'RECEITA', '🏪'], ['Outras Receitas', 'RECEITA', '➕'], ['Alimentação', 'DESPESA', '🍽️'], ['Transporte', 'DESPESA', '🚌'], ['Eletricidade', 'DESPESA', '💡'], ['Comunicações', 'DESPESA', '📱'], ['Renda', 'DESPESA', '🏠'], ['Igreja e Doações', 'DESPESA', '⛪'], ['Outros', 'DESPESA', '📦']].map(([nome, tipo, icone]) => ({ nome, tipo, icone }));
  const painel = {
    geradoEm: new Date().toISOString(), geminiAtivo: true,
    saldos: { total: 32450, disponivel: 24450, poupanca: 8000, contas: [{ id: 'c1', nome: 'Carteira', tipo: 'Dinheiro', saldo: 2100, ativa: true }, { id: 'c2', nome: 'M-Pesa', tipo: 'Carteira Móvel', saldo: 4050, ativa: true }, { id: 'c3', nome: 'e-Mola', tipo: 'Carteira Móvel', saldo: 300, ativa: true }, { id: 'c4', nome: 'Banco', tipo: 'Banco', saldo: 18000, ativa: true }, { id: 'c5', nome: 'Poupança', tipo: 'Poupança', saldo: 8000, ativa: true }] },
    mes: { receitas: 25000, despesas: 8050, saldo: 16950, porCategoria: { 'Alimentação': 4500, 'Eletricidade': 1500, 'Igreja e Doações': 1000, 'Transporte': 600, 'Comunicações': 450 }, receitasPorCategoria: { 'Salário': 25000 }, maioresDespesas: movs.filter((m) => m.tipo === 'DESPESA').sort((a, b) => b.valor - a.valor).slice(0, 4), nDespesas: 6 },
    mesAnterior: { receitas: 24000, despesas: 9800 },
    tendencia: [5, 4, 3, 2, 1, 0].map((k, i) => ({ mes: ym(k), receitas: [23000, 24500, 23800, 26000, 24000, 25000][i], despesas: [12000, 9800, 14100, 11200, 9800, 8050][i] })),
    orcamento: [{ mes: ym(0), categoria: 'Alimentação', limite: 5000, gasto: 4500, restante: 500, pct: 90 }, { mes: ym(0), categoria: 'Transporte', limite: 2000, gasto: 600, restante: 1400, pct: 30 }],
    metas: [{ id: 'm1', nome: 'Fundo de emergência', alvo: 30000, atual: 8000, pct: 26.7, prazo: d(-200), estado: 'ATIVA' }],
    dividas: { devo: 2000, aReceber: 500, abertas: 2 },
    alertas: [{ nivel: 'medio', texto: '⚠️ Alimentação já usou 90% do orçamento (restam 500,00 MT).' }],
    ultimos: movs.slice(0, 6), categorias: cats, contas: [{ nome: 'Carteira' }, { nome: 'M-Pesa' }, { nome: 'e-Mola' }, { nome: 'Banco' }, { nome: 'Poupança' }]
  };
  const so = () => { throw new Error('Modo demonstração: nada é guardado. Liga a tua folha Google para usar a sério.'); };
  return {
    api: async (acao, dados) => {
      await new Promise((r) => setTimeout(r, 250));
      switch (acao) {
        case 'painel': return painel;
        case 'movimentos': return movs.filter((m) => !dados.tipo || m.tipo === dados.tipo);
        case 'mensagem': return { acao: 'consulta', resposta: '🤖 *Modo demonstração*\nNa versão ligada à tua folha eu registaria ou responderia a: _"' + dados.texto + '"_\n\n💰 Saldo de exemplo: *32.450,00 MT*' };
        case 'orcamento': return painel.orcamento;
        case 'metas': return painel.metas;
        case 'dividas': return [{ id: 'd1', tipo: 'DEVO', pessoa: 'Carlos', total: 3000, pago: 1000, restante: 2000, vencimento: d(-10), estado: 'ABERTA', descricao: '' }, { id: 'd2', tipo: 'A RECEBER', pessoa: 'Ana', total: 500, pago: 0, restante: 500, vencimento: '', estado: 'ABERTA', descricao: 'Empréstimo' }];
        case 'recorrentes': return [{ id: 'r1', descricao: 'Renda da casa', tipo: 'DESPESA', valor: 6000, categoria: 'Renda', conta: 'Banco', dia: 5, ativa: true, ultimo: '' }];
        case 'resumo': return Object.assign({}, painel.mes);
        case 'contas': return painel.saldos;
        case 'config': return { CONTA_PADRAO: 'Carteira', GEMINI_ATIVO: 'SIM', GEMINI_MODELO: 'gemini-3.5-flash-lite', CONFIANCA_MINIMA: '0.75', ALERTA_ORCAMENTO_PCT: '80', ALERTA_SALDO_MINIMO: '1000', ALERTA_DIVIDA_DIAS: '3', ALERTAS_EMAIL: 'SIM', BACKUP_MANTER: '30', geminiConfigurado: true, ponteConfigurada: false, metaConfigurada: false, automatismos: true };
        case 'auditoria': return [{ data: new Date().toISOString(), acao: 'CRIAR', entidade: 'MOVIMENTO', detalhes: 'DESPESA 300,00 MT · Alimentação', origem: 'APP' }];
        case 'backups': return [{ id: 'b1', nome: 'Backup POTE (DIÁRIO)', data: d(0) + 'T06:00' }];
        case 'logout': return { ok: true };
        default: return so();
      }
    }
  };
})();

/* =========================== Arranque =========================== */
window.addEventListener('hashchange', () => {
  const a = location.hash.replace('#', '');
  if ((S.token || S.demo) && $('#conteudo') && a && a !== S.aba) ir(a);
});
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); S.instalarEvento = e; });
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
(function iniciar() {
  if (S.token || S.demo) { renderApp(); ir(location.hash.replace('#', '') || 'inicio'); }
  else renderEntrada();
})();
