// ══════════════════════════════════════════
// CONFIG
// ══════════════════════════════════════════
const SUPABASE_URL = 'https://ssuigqzgbdbkrhylvyio.supabase.co';
const SUPABASE_KEY = 'sb_publishable_pSwYqSArA9Uhy2OP9TG1qQ_KoXSBeLQ';
const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// ══════════════════════════════════════════
// AUTH - ACESSO CHEFIA
// ══════════════════════════════════════════
const authContainer = document.getElementById('auth-container') || document.getElementById('login-form');
const dashWrapper   = document.getElementById('dashboard-wrapper');
const loginError    = document.getElementById('login-error');
const userLabel     = document.getElementById('user-email-label');

let checandoSessao = false;

function mostrarDashboard() {
    if (authContainer) authContainer.style.display = 'none';
    if (dashWrapper) dashWrapper.style.display = 'block';
}

function mostrarLogin() {
    if (authContainer) authContainer.style.display = 'flex';
    if (dashWrapper) dashWrapper.style.display = 'none';
}

function iniciarApp() {
    carregarContadores();
    carregarSelectsFiltro();
    renderizarPeriodo();
}

// Verifica se o usuário que logou realmente existe na tabela de chefia
async function validarAcessoChefia(session) {
    if (checandoSessao) return;
    checandoSessao = true;
    
    try {
        const { data: perfil, error } = await db
            .from('chefia_perfis')
            .select('nome_completo, nivel_acesso')
            .eq('id', session.user.id)
            .single();

        if (error) {
            console.error("Erro ao ler tabela chefia_perfis:", error);
            if (loginError) loginError.textContent = "❌ Acesso negado: Perfil de chefia não encontrado.";
            await db.auth.signOut();
            mostrarLogin();
            return;
        }
        
        if (perfil) {
            // Sucesso! Carrega o painel
            if (userLabel) userLabel.textContent = `${perfil.nome_completo} (${perfil.nivel_acesso})`;
            if (loginError) loginError.textContent = '';
            mostrarDashboard();
            iniciarApp();
        }
    } catch (err) {
        console.error("Erro crítico na validação de acesso:", err);
        if (loginError) loginError.textContent = "❌ Erro no sistema. Pressione F12 para ver o Console.";
        await db.auth.signOut();
        mostrarLogin();
    } finally {
        checandoSessao = false;
    }
}

// O monitor de estado reage quando o login acontece ou a página é atualizada
db.auth.onAuthStateChange((event, session) => {
    if (session) {
        validarAcessoChefia(session);
    } else {
        mostrarLogin();
    }
});

// Ação do Botão de Login
document.getElementById('btn-entrar').addEventListener('click', async () => {
    const email = document.getElementById('inp-email').value.trim();
    const senha = document.getElementById('inp-senha').value;
    
    if (!email || !senha) {
        if (loginError) loginError.textContent = '⚠️ Preencha o e-mail e a senha.';
        return;
    }

    // Etapa 1 do aviso
    if (loginError) loginError.textContent = 'Autenticando no Supabase...';
    
    try {
        const { error } = await db.auth.signInWithPassword({ email, password: senha });
        
        if (error) {
            console.error("Erro de Autenticação:", error.message);
            let msgAmigavel = error.message;
            if (msgAmigavel === 'Invalid login credentials') msgAmigavel = 'E-mail ou senha inválidos.';
            if (msgAmigavel === 'Email not confirmed') msgAmigavel = 'Confirme seu e-mail na sua caixa de entrada.';
            if (loginError) loginError.textContent = '❌ ' + msgAmigavel;
            return; // Interrompe se deu erro na senha
        }
        
        // Etapa 2 do aviso (Se a senha estiver certa, o onAuthStateChange vai assumir a validação da tabela)
        if (loginError) loginError.textContent = 'Validando permissões de chefia...';

    } catch (err) {
        console.error("Exceção no JS ao logar:", err);
        if (loginError) loginError.textContent = '❌ Ocorreu um erro inesperado.';
    }
});

const btnSair = document.getElementById('btn-sair') || document.querySelector('.btn-sair') || document.querySelector('.btn-logout');
if (btnSair) {
    btnSair.addEventListener('click', async () => {
        await db.auth.signOut();
        window.location.reload(); // Recarrega a página para limpar a memória
    });
}

// ══════════════════════════════════════════
// PERÍODO
// ══════════════════════════════════════════
let periodoAtual = 'dia';

async function atualizarContadoresPeriodo() {
    const periodos = [
        { id: 'dia', period: 'dia' },
        { id: 'mes', period: 'mes' },
        { id: 'ano', period: 'ano' },
        { id: 'todos', period: 'todos' }
    ];

    for (const { id, period } of periodos) {
        const filtrarNoCliente = Boolean(filtrosAtivos.condutor || filtrosAtivos.local);
        let q = filtrarNoCliente
            ? db.from('ocorrencias').select('*')
            : db.from('ocorrencias').select('*', { count: 'exact', head: true });
        
        // Se filtros de data avançados, usa eles; senão usa o período
        if (filtrosAtivos.dataIni || filtrosAtivos.dataFim) {
            if (filtrosAtivos.dataIni)  q = q.gte('data', filtrosAtivos.dataIni);
            if (filtrosAtivos.dataFim)  q = q.lte('data', filtrosAtivos.dataFim);
        } else {
            const range = getRangePeriodo(period);
            if (range) {
                q = q.gte('data', range.gte).lte('data', range.lte);
            }
        }
        
        // Local e agente são filtrados no cliente para aceitar busca parcial e cruzamentos.
        if (filtrosAtivos.codigo)   q = q.eq('codigo_descricao', filtrosAtivos.codigo);
        
        if (!filtrarNoCliente) {
            q = filtrarPorAgente(q);
        }

        const { data, count, error } = await q;
        const total = filtrarNoCliente
            ? (data || [])
                .filter(oc => ocorrenciaTemLocal(oc, filtrosAtivos.local))
                .filter(oc => ocorrenciaTemAgente(oc, filtrosAtivos.condutor))
                .length
            : (count || 0);
        
        const element = document.getElementById(`count-${id}`);
        if (element) {
            element.textContent = error ? '—' : total;
        }
    }
}

function setPeriod(p) {
    periodoAtual = p;
    // Não limpa filtros ao trocar período - mantém até limpar manualmente
    document.querySelectorAll('.tab-card').forEach(c => {
        c.classList.toggle('active', c.dataset.period === p);
    });
    renderizarPeriodo();
    atualizarContadoresPeriodo();
}

// Retorna { gte, lte } para filtro de data baseado no período
function getRangePeriodo(periodo) {
    const hoje = new Date();
    const pad  = n => String(n).padStart(2, '0');
    const y    = hoje.getFullYear();
    const m    = pad(hoje.getMonth() + 1);
    const d    = pad(hoje.getDate());
    
    // Descobre dinamicamente o último dia do mês atual
    const ultimoDia = pad(new Date(y, hoje.getMonth() + 1, 0).getDate());

    if (periodo === 'dia')   return { gte: `${y}-${m}-${d}`, lte: `${y}-${m}-${d}` };
    if (periodo === 'mes')   return { gte: `${y}-${m}-01`,   lte: `${y}-${m}-${ultimoDia}` };
    if (periodo === 'ano')   return { gte: `${y}-01-01`,     lte: `${y}-12-31`     };
    return null; // todos — sem filtro de data
}

// ══════════════════════════════════════════
// CONTADORES
// ══════════════════════════════════════════
async function carregarContadores() {
    const hoje = new Date();
    const pad  = n => String(n).padStart(2, '0');
    const y    = hoje.getFullYear();
    const m    = pad(hoje.getMonth() + 1);
    const d    = pad(hoje.getDate());
    
    // Descobre dinamicamente o último dia do mês atual
    const ultimoDia = pad(new Date(y, hoje.getMonth() + 1, 0).getDate());

    const periodos = [
        { id: 'dia',   gte: `${y}-${m}-${d}`, lte: `${y}-${m}-${d}` },
        { id: 'mes',   gte: `${y}-${m}-01`,   lte: `${y}-${m}-${ultimoDia}` },
        { id: 'ano',   gte: `${y}-01-01`,     lte: `${y}-12-31`     },
        { id: 'todos', gte: null,             lte: null              },
    ];

    for (const p of periodos) {
        let q = db.from('ocorrencias').select('id', { count: 'exact', head: true });
        if (p.gte) q = q.gte('data', p.gte).lte('data', p.lte);
        const { count } = await q;
        document.getElementById(`count-${p.id}`).textContent = count ?? 0;
    }
}

// ══════════════════════════════════════════
// FILTROS
// ══════════════════════════════════════════
let filtrosAtivos = {};
let selectsCarregados = false;

function filtrarPorAgente(q) {
    if (!filtrosAtivos.condutor) return q;

    const agente = filtrosAtivos.condutor;
    return q.or(`condutor.ilike.%${agente}%,apoio.ilike.%${agente}%,agentes_adicionais.ilike.%${agente}%`);
}

function ocorrenciaTemAgente(oc, agente) {
    if (!agente) return true;

    const busca = String(agente).trim().toLocaleLowerCase('pt-BR');
    return ['condutor', 'apoio', 'agentes_adicionais'].some(campo => {
        const valor = oc[campo];
        if (Array.isArray(valor)) {
            return valor.some(item => String(item || '').toLocaleLowerCase('pt-BR').includes(busca));
        }
        return String(valor || '').toLocaleLowerCase('pt-BR').includes(busca);
    });
}

function normalizarTextoBusca(valor) {
    return String(valor || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLocaleLowerCase('pt-BR')
        .replace(/[^a-z0-9]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function ocorrenciaTemLocal(oc, localBusca) {
    if (!localBusca) return true;

    const termosBusca = normalizarTextoBusca(localBusca).split(' ').filter(Boolean);
    if (termosBusca.length === 0) return true;

    const localOcorrencia = normalizarTextoBusca(oc.local);
    return termosBusca.every(termo => localOcorrencia.includes(termo));
}

async function buscarTodosRegistros(tabela, campo) {
    const tamanhoPagina = 1000;
    let inicio = 0;
    let todos = [];

    while (true) {
        const fim = inicio + tamanhoPagina - 1;
        const { data, error } = await db
            .from(tabela)
            .select(campo)
            .range(inicio, fim);

        if (error) throw error;

        todos = todos.concat(data || []);

        if (!data || data.length < tamanhoPagina) {
            break;
        }

        inicio += tamanhoPagina;
    }

    return todos;
}

async function carregarSelectsFiltro() {
    if (selectsCarregados) return;
    selectsCarregados = true;

    try {
        // Busca paginada para garantir que listas grandes venham completas.
        const [cods, locs, ags, agentesOcorrencias] = await Promise.all([
            buscarTodosRegistros('lista_codigos', 'descricao'),
            buscarTodosRegistros('lista_setores', 'nome'),
            buscarTodosRegistros('funcionarios', 'det_codigo'),
            buscarTodosRegistros('ocorrencias', 'condutor,apoio,agentes_adicionais')
        ]);

        const agentesDosRegistros = [];
        (agentesOcorrencias || []).forEach(oc => {
            ['condutor', 'apoio'].forEach(campo => {
                if (oc[campo]) agentesDosRegistros.push({ det_codigo: oc[campo] });
            });

            const adicionais = oc.agentes_adicionais;
            if (Array.isArray(adicionais)) {
                adicionais.forEach(agente => agentesDosRegistros.push({ det_codigo: agente }));
            } else if (adicionais) {
                String(adicionais).split(/[;,]/).forEach(agente => {
                    if (agente.trim()) agentesDosRegistros.push({ det_codigo: agente.trim() });
                });
            }
        });

        function ordenarPorCodigo(a, b) {
            const numA = parseInt(String(a).match(/^\s*(\d+)/)?.[1] || '0', 10);
            const numB = parseInt(String(b).match(/^\s*(\d+)/)?.[1] || '0', 10);

            if (numA && numB && numA !== numB) {
                return numA - numB;
            }

            return a.localeCompare(b, 'pt-BR', { sensitivity: 'base', numeric: true });
        }

        function preencherCaixa(id, dados, campo, ordenar = null) {
            const selectElement = document.getElementById(id);
            if (!selectElement) return;

            // 1. Extrair os valores, limpar espaços extra e remover valores vazios
            let valores = (dados || [])
                .map(item => item[campo] ? String(item[campo]).trim() : '')
                .filter(val => val !== '');

            // 2. Remover duplicados para evitar repetições
            valores = [...new Set(valores)];

            // 3. Ordenar valores
            valores.sort(ordenar || ((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' })));

            // 4. Injetar no HTML garantindo que "Todos" fica no topo
            selectElement.innerHTML = '<option value="">Todos</option>';
            valores.forEach(val => {
                const opt = document.createElement('option');
                opt.value = val;
                opt.textContent = val;
                selectElement.appendChild(opt);
            });
        }

        function preencherListaBusca(inputId, listaId, dados, campo) {
            const inputElement = document.getElementById(inputId);
            const listaElement = document.getElementById(listaId);
            if (!inputElement || !listaElement) return;

            let valores = (dados || [])
                .map(item => item[campo] ? String(item[campo]).trim() : '')
                .filter(val => val !== '');

            valores = [...new Set(valores)];
            valores.sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }));

            listaElement.innerHTML = '';

            const renderizarOpcoes = () => {
                const busca = normalizarTextoBusca(inputElement.value);
                const termosBusca = busca.split(' ').filter(Boolean);
                const filtrados = valores
                    .filter(val => {
                        const valorNormalizado = normalizarTextoBusca(val);
                        return termosBusca.length === 0 || termosBusca.every(termo => valorNormalizado.includes(termo));
                    })
                    .slice(0, 80);

                listaElement.innerHTML = '';

                if (filtrados.length === 0) {
                    listaElement.classList.add('hidden');
                    return;
                }

                filtrados.forEach(val => {
                    const opt = document.createElement('button');
                    opt.type = 'button';
                    opt.className = 'local-option';
                    opt.textContent = val;
                    opt.addEventListener('mousedown', event => {
                        event.preventDefault();
                        inputElement.value = val;
                        listaElement.classList.add('hidden');
                    });
                    listaElement.appendChild(opt);
                });

                listaElement.classList.remove('hidden');
            };

            inputElement.addEventListener('focus', renderizarOpcoes);
            inputElement.addEventListener('click', renderizarOpcoes);
            inputElement.addEventListener('input', renderizarOpcoes);
            inputElement.addEventListener('blur', () => {
                setTimeout(() => listaElement.classList.add('hidden'), 120);
            });
        }

        // Aplica a lógica nas três caixas
        preencherCaixa('f-codigo', cods, 'descricao', ordenarPorCodigo);
        preencherListaBusca('f-local', 'lista-locais', locs, 'nome');
        preencherCaixa('f-condutor', [...(ags || []), ...agentesDosRegistros], 'det_codigo');

    } catch (erro) {
        console.error("Erro ao carregar os filtros: ", erro);
    }
}

function aplicarFiltros() {
    const localFiltro = document.getElementById('f-local').value.trim();

    filtrosAtivos = {
        dataIni:  document.getElementById('f-data-ini').value  || null,
        dataFim:  document.getElementById('f-data-fim').value  || null,
        local:    localFiltro || null,
        codigo:   document.getElementById('f-codigo').value    || null,
        condutor: document.getElementById('f-condutor').value  || null,
    };
    renderizarPeriodo();
    atualizarContadoresPeriodo();
}

function limparFiltros(rerenderizar = true) {
    ['f-data-ini','f-data-fim','f-local','f-codigo','f-condutor']
        .forEach(id => { document.getElementById(id).value = ''; });
    filtrosAtivos = {};
    if (rerenderizar) {
        renderizarPeriodo();
        atualizarContadoresPeriodo();
    }
}

// ══════════════════════════════════════════
// BUSCAR DADOS
// ══════════════════════════════════════════
async function buscarOcorrencias() {
    let q = db.from('ocorrencias').select('*').order('data', { ascending: false });

    // Se filtros de data avançados estão preenchidos, eles sobrescrevem o período
    if (filtrosAtivos.dataIni || filtrosAtivos.dataFim) {
        if (filtrosAtivos.dataIni)  q = q.gte('data', filtrosAtivos.dataIni);
        if (filtrosAtivos.dataFim)  q = q.lte('data', filtrosAtivos.dataFim);
    } else {
        // Senão, usa o filtro de período (tabs)
        const range = getRangePeriodo(periodoAtual);
        if (range) {
            q = q.gte('data', range.gte).lte('data', range.lte);
        }
    }

    // Filtros não-data
    if (filtrosAtivos.codigo)   q = q.eq('codigo_descricao', filtrosAtivos.codigo);
    const aplicarFiltroNoCliente = Boolean(filtrosAtivos.local || filtrosAtivos.condutor);

    const { data, error } = await q;
    if (error) { console.error(error); return []; }

    const dados = data || [];
    return aplicarFiltroNoCliente
        ? dados
            .filter(oc => ocorrenciaTemLocal(oc, filtrosAtivos.local))
            .filter(oc => ocorrenciaTemAgente(oc, filtrosAtivos.condutor))
        : dados;
}

// ══════════════════════════════════════════
// VARIÁVEL GLOBAL PARA DADOS DA TABELA
// ══════════════════════════════════════════
let tabelaOcorrenciasData = [];
let tabelaOcorrenciasSortCol = 'numero_ocorrencia'; // Ordenação padrão por #
let tabelaOcorrenciasSortAsc = false; // Decrescente (maior para menor)

// ══════════════════════════════════════════
// RENDERIZAR
// ══════════════════════════════════════════
async function renderizarPeriodo() {
    const tbody    = document.getElementById('tabela-body');
    const badgeTab = document.getElementById('badge-tabela');

    tbody.innerHTML = `<tr><td colspan="11"><div class="state-msg">Carregando...</div></td></tr>`;

    const dados = await buscarOcorrencias();
    tabelaOcorrenciasData = dados; // Armazena os dados para ordenação

    badgeTab.textContent = `${dados.length} registro${dados.length !== 1 ? 's' : ''}`;

    renderizarTabelaOcorrencias();
    renderizarTabelasResumo(dados);
    
    // Atualiza ícone de ordenação padrão no cabeçalho
    const thead = document.querySelector('#tabela-body').closest('table').querySelector('thead');
    if (thead) {
        thead.querySelectorAll('th').forEach(th => {
            th.querySelector('.sort-icon') && (th.querySelector('.sort-icon').textContent = '');
        });
        const colMap = {
            'numero_ocorrencia': 0,
            'data': 1,
            'codigo_descricao': 2,
            'local': 3,
            'id_viatura_vinculada': 4,
            'condutor': 5,
            'apoio': 6,
            'hora_inicial': 7,
            'hora_final': 8,
            'status': 9
        };
        const idx = colMap[tabelaOcorrenciasSortCol];
        if (idx !== undefined) {
            const ths = thead.querySelectorAll('th');
            if (ths[idx]) {
                const icon = ths[idx].querySelector('.sort-icon');
                if (icon) icon.textContent = tabelaOcorrenciasSortAsc ? ' ↑' : ' ↓';
            }
        }
    }
}

function renderizarTabelaOcorrencias() {
    const tbody = document.getElementById('tabela-body');
    const dados = tabelaOcorrenciasData;

    if (dados.length === 0) {
        tbody.innerHTML = `<tr><td colspan="11"><div class="state-msg">Nenhuma ocorrência neste período</div></td></tr>`;
        return;
    }

    // Ordena os dados se houver coluna de ordenação definida
    let dadosOrdenados = [...dados];
    if (tabelaOcorrenciasSortCol) {
        dadosOrdenados.sort((a, b) => {
            let valA = a[tabelaOcorrenciasSortCol];
            let valB = b[tabelaOcorrenciasSortCol];

            // Trata campos numéricos (número da ocorrência)
            if (tabelaOcorrenciasSortCol === 'numero_ocorrencia') {
                valA = parseInt(valA, 10) || 0;
                valB = parseInt(valB, 10) || 0;
                return tabelaOcorrenciasSortAsc ? valA - valB : valB - valA;
            }

            // Trata valores nulos/vazios para outros campos
            if (valA == null || valA === '') valA = '';
            if (valB == null || valB === '') valB = '';

            // Trata datas
            if (tabelaOcorrenciasSortCol === 'data') {
                valA = new Date(valA + 'T00:00:00');
                valB = new Date(valB + 'T00:00:00');
            }

            if (valA < valB) return tabelaOcorrenciasSortAsc ? -1 : 1;
            if (valA > valB) return tabelaOcorrenciasSortAsc ? 1 : -1;
            return 0;
        });
    }

    tbody.innerHTML = dadosOrdenados.map(r => {
        const dataFmt = r.data ? new Date(r.data + 'T00:00:00').toLocaleDateString('pt-BR') : '—';
        const fmt     = h => h ? h.substring(0, 5) : '—';
        const badge   = r.status === 'aberto'
            ? `<span class="badge-aberta"><span class="dot"></span>ABERTA</span>`
            : `<span class="badge-fechada"><span class="dot"></span>FECHADA</span>`;
        return `<tr onclick="abrirModalOcorrencia('${r.id}')">
            <td>${r.numero_ocorrencia || '—'}</td>
            <td>${dataFmt}</td>
            <td>${r.codigo_descricao || '—'}</td>
            <td>${r.local || '—'}</td>
            <td>${r.id_viatura_vinculada || '—'}</td>
            <td>${r.condutor || '—'}</td>
            <td>${r.apoio || '—'}</td>
            <td>${fmt(r.hora_inicial)}</td>
            <td>${fmt(r.hora_final)}</td>
            <td>${badge}</td>
            <td><button class="btn-ver" onclick="event.stopPropagation();abrirModalOcorrencia('${r.id}')">👁 Ver</button></td>
        </tr>`;
    }).join('');
}

function sortTabelaOcorrencias(col) {
    if (tabelaOcorrenciasSortCol === col) {
        tabelaOcorrenciasSortAsc = !tabelaOcorrenciasSortAsc;
    } else {
        tabelaOcorrenciasSortCol = col;
        tabelaOcorrenciasSortAsc = true;
    }

    // Atualiza ícones no thead
    const thead = document.querySelector('#tabela-body').closest('table').querySelector('thead');
    thead.querySelectorAll('th').forEach(th => {
        th.querySelector('.sort-icon') && (th.querySelector('.sort-icon').textContent = '');
    });

    // Encontra o índice da coluna clicada
    const ths = thead.querySelectorAll('th');
    const colMap = {
        'numero_ocorrencia': 0, 'data': 1, 'codigo_descricao': 2, 'local': 3,
        'id_viatura_vinculada': 4, 'condutor': 5, 'apoio': 6, 'hora_inicial': 7,
        'hora_final': 8, 'status': 9
    };
    const idx = colMap[col];
    if (ths[idx]) {
        const icon = ths[idx].querySelector('.sort-icon');
        if (icon) icon.textContent = tabelaOcorrenciasSortAsc ? ' ↑' : ' ↓';
    }

    renderizarTabelaOcorrencias();
}

// ══════════════════════════════════════════
// MODAL DETALHE DA OCORRÊNCIA
// ══════════════════════════════════════════
async function abrirModalOcorrencia(id) {
    const modal = document.getElementById('modal-ocorrencia');
    const body  = document.getElementById('modal-oc-body');
    const title = modal.querySelector('h3');
    modal.querySelector('.modal-card')?.classList.remove('modal-card-lista');
    if (title) title.textContent = 'Detalhes da Ocorrência';
    modal.classList.remove('hidden');
    body.innerHTML = '<p style="color:var(--muted);font-family:\'DM Mono\',monospace;font-size:12px;">Carregando...</p>';

    const { data: oc, error } = await db.from('ocorrencias').select('*').eq('id', id).single();

    if (error || !oc) {
        body.innerHTML = '<p style="color:var(--red);">Erro ao carregar ocorrência.</p>';
        return;
    }

    const fmt     = h => h ? h.substring(0, 5) : '—';
    const dataFmt = oc.data ? new Date(oc.data + 'T00:00:00').toLocaleDateString('pt-BR') : '—';
    const statusHtml = oc.status === 'aberto'
        ? `<span class="modal-status-ab">● ABERTA</span>`
        : `<span class="modal-status-fc">● FECHADA</span>`;

    const obsHtml = oc.observacao
        ? `<div class="modal-field" style="grid-column:1/-1;">
               <label>Observação</label>
               <div class="modal-obs">${oc.observacao}</div>
           </div>`
        : '';

    // Processa fotos_urls: aceita string única ou array de URLs completas
    const rawFotos = oc.fotos_urls || [];
    const fotos = Array.isArray(rawFotos) ? rawFotos : [rawFotos];
    const validFotos = fotos.filter(url => url && typeof url === 'string');
    const fotoHtml = validFotos.length > 0
        ? `<div class="modal-field modal-foto" style="grid-column:1/-1;">
               <label>Fotos</label>
               ${validFotos.map(url => `<img src="${url}" alt="Foto da ocorrência" style="max-width:100%; border-radius:12px; margin-top:8px; margin-bottom:8px; display:block;">`).join('')}
           </div>`
        : '';

    body.innerHTML = `
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;">
            <div class="modal-field" style="grid-column:1/-1;">
                <label>Status</label>
                <span style="padding:6px 0;font-family:'DM Mono',monospace;">${statusHtml}</span>
            </div>
            <div class="modal-field">
                <label>Nº Ocorrência</label>
                <span class="modal-field span">${oc.numero_ocorrencia || '—'}</span>
            </div>
            <div class="modal-field">
                <label>Data</label>
                <span class="modal-field span">${dataFmt}</span>
            </div>
            <div class="modal-field">
                <label>Código</label>
                <span class="modal-field span">${oc.codigo_descricao || '—'}</span>
            </div>
            <div class="modal-field">
                <label>Local</label>
                <span class="modal-field span">${oc.local || '—'}</span>
            </div>
            <div class="modal-field">
                <label>Viatura</label>
                <span class="modal-field span">${oc.id_viatura_vinculada || '—'}</span>
            </div>
            <div class="modal-field">
                <label>Hora Inicial</label>
                <span class="modal-field span">${fmt(oc.hora_inicial)}</span>
            </div>
            <div class="modal-field">
                <label>Condutor</label>
                <span class="modal-field span">${oc.condutor || '—'}</span>
            </div>
            <div class="modal-field">
                <label>Hora Final</label>
                <span class="modal-field span">${fmt(oc.hora_final)}</span>
            </div>
            <div class="modal-field">
                <label>Apoio</label>
                <span class="modal-field span">${oc.apoio || '—'}</span>
            </div>
            ${obsHtml}
            ${fotoHtml}
        </div>`;
}

function abrirModalOcorrenciasPorCodigo(codigoEncoded) {
    const codigo = decodeURIComponent(codigoEncoded);
    const modal = document.getElementById('modal-ocorrencia');
    const body  = document.getElementById('modal-oc-body');
    const title = modal.querySelector('h3');
    const card  = modal.querySelector('.modal-card');
    const fmtHora = h => h ? h.substring(0, 5) : '—';

    const ocorrencias = tabelaOcorrenciasData
        .filter(r => (r.codigo_descricao || 'Sem código') === codigo)
        .sort((a, b) => {
            const numeroA = parseInt(a.numero_ocorrencia, 10) || 0;
            const numeroB = parseInt(b.numero_ocorrencia, 10) || 0;
            return numeroB - numeroA;
        });

    card?.classList.add('modal-card-lista');
    if (title) title.textContent = 'Ocorrências do Código';
    modal.classList.remove('hidden');

    if (ocorrencias.length === 0) {
        body.innerHTML = '<p style="color:var(--muted);font-family:\'DM Mono\',monospace;font-size:12px;">Nenhuma ocorrência encontrada para este código.</p>';
        return;
    }

    body.innerHTML = `
        <div class="modal-lista-head">
            <strong>${escapeHtml(codigo)}</strong>
            <span>${ocorrencias.length} ocorrência${ocorrencias.length !== 1 ? 's' : ''}</span>
        </div>
        <div class="modal-ocorrencias-lista">
            ${ocorrencias.map(oc => {
                const dataFmt = oc.data ? new Date(oc.data + 'T00:00:00').toLocaleDateString('pt-BR') : '—';
                const statusClass = oc.status === 'aberto' ? 'badge-aberta' : 'badge-fechada';
                const statusText = oc.status === 'aberto' ? 'ABERTA' : 'FECHADA';

                return `<button class="modal-ocorrencia-card" type="button" onclick="abrirModalOcorrencia('${oc.id}')">
                    <span class="modal-ocorrencia-main">
                        <strong>Nº ${escapeHtml(oc.numero_ocorrencia || '—')}</strong>
                        <span>${escapeHtml(dataFmt)} &bull; ${escapeHtml(oc.local || '—')}</span>
                        <span class="modal-ocorrencia-equipe">
                            <span><b>Viatura:</b> ${escapeHtml(oc.id_viatura_vinculada || '—')}</span>
                            <span><b>Condutor:</b> ${escapeHtml(oc.condutor || '—')}</span>
                            <span><b>Apoio:</b> ${escapeHtml(oc.apoio || '—')}</span>
                        </span>
                    </span>
                    <span class="modal-ocorrencia-meta">
                        <span>${escapeHtml(fmtHora(oc.hora_inicial))} - ${escapeHtml(fmtHora(oc.hora_final))}</span>
                        <span class="${statusClass}"><span class="dot"></span>${statusText}</span>
                    </span>
                </button>`;
            }).join('')}
        </div>`;
}

function fecharModalOcorrencia() {
    const modal = document.getElementById('modal-ocorrencia');
    modal.classList.add('hidden');
    modal.querySelector('.modal-card')?.classList.remove('modal-card-lista');
}

// Fechar modal ao clicar fora
document.getElementById('modal-ocorrencia').addEventListener('click', function(e) {
    if (e.target === this) fecharModalOcorrencia();
});

// ══════════════════════════════════════════
// GRÁFICOS
// ══════════════════════════════════════════
const CORES = [
    '#00a878','#3b82f6','#f59e0b','#ef4444','#8b5cf6',
    '#06b6d4','#f97316','#10b981','#ec4899','#6366f1',
    '#84cc16','#14b8a6','#f43f5e','#a855f7','#0ea5e9'
];

let chartQtd   = null;
let chartHoras = null;

function calcularDuracao(horaInicial, horaFinal) {
    if (!horaInicial || !horaFinal) return 0;
    const [h1, m1] = horaInicial.split(':').map(Number);
    const [h2, m2] = horaFinal.split(':').map(Number);
    const minutos  = (h2 * 60 + m2) - (h1 * 60 + m1);
    return minutos > 0 ? +(minutos / 60).toFixed(2) : 0;
}

function escapeHtml(valor) {
    return String(valor ?? '').replace(/[&<>"']/g, char => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[char]));
}

function renderSortedRows(tbody, tipo) {
    const rows = [...tbody._data];
    const col  = tbody._sortCol;
    if (col) {
        rows.sort((a, b) => {
            let va, vb;
            if (col === 'label') {
                // Extrai o número do início da string (ex: "11 - Monitoramento" -> 11)
                const numA = parseInt(a.label, 10) || 0;
                const numB = parseInt(b.label, 10) || 0;
                va = numA;
                vb = numB;
            } else {
                va = a.val;
                vb = b.val;
            }
            return tbody._sortAsc ? (va > vb ? 1 : -1) : (va < vb ? 1 : -1);
        });
    }
    if (tipo === 'qtd') {
        tbody.innerHTML = rows.map(r => `
            <tr>
                <td>
                    <button class="resumo-code-btn" type="button" onclick="abrirModalOcorrenciasPorCodigo('${encodeURIComponent(r.label)}')">
                        <span class="resumo-color-dot" style="background:${r.color}"></span>${escapeHtml(r.label)}
                    </button>
                </td>
                <td style="color:var(--accent);font-weight:600">${r.val} ocorrências</td>
            </tr>`).join('');
    } else {
        tbody.innerHTML = rows.map(r => {
            const totalMin = Math.round(r.val * 60); // converte horas decimais para minutos
            const hrs = Math.floor(totalMin / 60);
            const mins = totalMin % 60;
            const texto = hrs > 0 ? `${hrs} hora${hrs !== 1 ? 's' : ''}${mins > 0 ? ` e ${mins} minuto${mins !== 1 ? 's' : ''}` : ''}` : `${mins} minuto${mins !== 1 ? 's' : ''}`;
            return `<tr>
                <td>
                    <button class="resumo-code-btn" type="button" onclick="abrirModalOcorrenciasPorCodigo('${encodeURIComponent(r.label)}')">
                        <span class="resumo-color-dot" style="background:${r.color}"></span>${escapeHtml(r.label)}
                    </button>
                </td>
                <td style="color:var(--yellow);font-weight:600">${texto}</td>
            </tr>`;
        }).join('');
    }
}

function sortResumoTable(tbodyId, col, tipo) {
    const tbody = document.getElementById(tbodyId);
    if (!tbody || !tbody._data) return;
    if (tbody._sortCol === col) {
        tbody._sortAsc = !tbody._sortAsc;
    } else {
        tbody._sortCol = col;
        tbody._sortAsc = true;
    }
    // atualiza ícones no thead
    const thead = tbody.closest('table').querySelector('thead');
    thead.querySelectorAll('th').forEach(th => {
        th.querySelector('.sort-icon') && (th.querySelector('.sort-icon').textContent = '');
    });
    const ths = thead.querySelectorAll('th');
    const idx = col === 'label' ? 0 : 1;
    if (ths[idx]) {
        const icon = ths[idx].querySelector('.sort-icon');
        if (icon) icon.textContent = tbody._sortAsc ? ' ↑' : ' ↓';
    }
    renderSortedRows(tbody, tipo);
}

// ══════════════════════════════════════════
// PLUGIN CUSTOMIZADO (REGRA DA METADE / DIAGONAL FORÇADA)
// ══════════════════════════════════════════
const leaderLinePlugin = {
    id: 'leaderLine',
    afterDraw: (chart) => {
        const ctx = chart.ctx;
        const labelScale = chart.options.plugins?.leaderLine?.labelScale || 1;
        const minDistance = 20 * labelScale;
        const fontSize = 11 * labelScale;
        const pillPadX = 5 * labelScale;
        const pillPadY = 3 * labelScale;
        const pillTextH = 14 * labelScale;
        const pillRadius = 5 * labelScale;
        const elbowGap = 18 * labelScale;
        const finalGap = 30 * labelScale;
        const pointRadius = 3 * labelScale;

        chart.data.datasets.forEach((dataset, i) => {
            const meta = chart.getDatasetMeta(i);
            const total = dataset.data.reduce((acc, cur) => acc + cur, 0);

            const leftLabels = [];
            const rightLabels = [];

            meta.data.forEach((arc, index) => {
                const value = dataset.data[index];
                if (value === 0 || !total) return; 
                
                const color = dataset.backgroundColor[index];
                const percentage = ((value / total) * 100).toFixed(1) + '%';
                
                const cx = arc.x;
                const cy = arc.y;
                const midAngle = arc.startAngle + (arc.endAngle - arc.startAngle) / 2;
                const r = arc.outerRadius;
                
                const startX = cx + Math.cos(midAngle) * r;
                const startY = cy + Math.sin(midAngle) * r;
                
                const isRight = Math.cos(midAngle) > 0;
                const isTop = startY < cy; 
                
                let endY = startY + (isTop ? -25 : 25) * labelScale;
                
                const labelData = {
                    index, color, percentage, startX, startY, endY, isRight, cx, cy, r
                };
                
                if (isRight) rightLabels.push(labelData);
                else leftLabels.push(labelData);
            });

            const resolveOverlaps = (labels) => {
                if (labels.length === 0) return;
                labels.sort((a, b) => a.endY - b.endY);
                for (let j = 1; j < labels.length; j++) {
                    if (labels[j].endY - labels[j - 1].endY < minDistance) {
                        labels[j].endY = labels[j - 1].endY + minDistance;
                    }
                }
                for (let j = labels.length - 2; j >= 0; j--) {
                    if (labels[j + 1].endY - labels[j].endY < minDistance) {
                        labels[j].endY = labels[j + 1].endY - minDistance;
                    }
                }
            };

            resolveOverlaps(rightLabels);
            resolveOverlaps(leftLabels);

            const allLabels = [...rightLabels, ...leftLabels];

            allLabels.forEach(label => {
                const { cx, r, isRight, startX, startY, endY, color, index, percentage } = label;
                const codLabelCompleto = chart.data.labels[index] || '';
                const match = codLabelCompleto.match(/^(\d+)/);
                const codLabel = match ? match[1] : codLabelCompleto;

                const elbowX = cx + (isRight ? 1 : -1) * (r + elbowGap);
                const finalX = elbowX + (isRight ? finalGap : -finalGap);

                // Linha conectora
                ctx.beginPath();
                ctx.moveTo(startX, startY);
                ctx.lineTo(elbowX, endY);
                ctx.lineTo(finalX, endY);
                ctx.strokeStyle = color;
                ctx.lineWidth = 1.5 * labelScale;
                ctx.stroke();

                // Bolinha na ponta
                ctx.beginPath();
                ctx.arc(finalX, endY, pointRadius, 0, 2 * Math.PI);
                ctx.fillStyle = '#f0f3f8';
                ctx.fill();
                ctx.lineWidth = 1.5 * labelScale;
                ctx.strokeStyle = color;
                ctx.stroke();

                // Pill com fundo
                const texto = `${codLabel} (${percentage})`;
                ctx.font = `bold ${fontSize}px "Outfit", sans-serif`;

                const textWidth = ctx.measureText(texto).width;
                const pillH = pillTextH + pillPadY * 2;
                const pillW = textWidth + pillPadX * 2;

                let pillX = isRight ? finalX + 6 * labelScale : finalX - 6 * labelScale - pillW;
                const pillY = endY - pillH / 2;

                // Fundo da pill
                ctx.beginPath();
                const rad = pillRadius;
                ctx.moveTo(pillX + rad, pillY);
                ctx.lineTo(pillX + pillW - rad, pillY);
                ctx.quadraticCurveTo(pillX + pillW, pillY, pillX + pillW, pillY + rad);
                ctx.lineTo(pillX + pillW, pillY + pillH - rad);
                ctx.quadraticCurveTo(pillX + pillW, pillY + pillH, pillX + pillW - rad, pillY + pillH);
                ctx.lineTo(pillX + rad, pillY + pillH);
                ctx.quadraticCurveTo(pillX, pillY + pillH, pillX, pillY + pillH - rad);
                ctx.lineTo(pillX, pillY + rad);
                ctx.quadraticCurveTo(pillX, pillY, pillX + rad, pillY);
                ctx.closePath();
                ctx.fillStyle = 'rgba(240, 243, 248, 0.92)';
                ctx.fill();
                ctx.strokeStyle = color;
                ctx.lineWidth = 1.2 * labelScale;
                ctx.stroke();

                // Texto dentro da pill
                ctx.font = `bold ${fontSize}px "Outfit", sans-serif`;
                ctx.fillStyle = color;
                ctx.textBaseline = 'middle';
                ctx.textAlign = 'left';
                ctx.fillText(texto, pillX + pillPadX, endY);
            });
        });
    }
};

function renderizarTabelasResumo(dados) {
    const counts = {};
    const horas  = {};

    dados.forEach(r => {
        const cod = r.codigo_descricao || 'Sem código';
        counts[cod] = (counts[cod] || 0) + 1;
        horas[cod]  = (horas[cod]  || 0) + calcularDuracao(r.hora_inicial, r.hora_final);
    });

    const labels = Object.keys(counts).sort();
    const totalQtd   = labels.reduce((s, l) => s + counts[l], 0);
    const totalHoras = labels.reduce((s, l) => s + horas[l],  0);

    // ── TABELA QUANTIDADE ──
    const tbodyQtd = document.getElementById('tabela-qtd-corpo');
    if (tbodyQtd) {
        tbodyQtd._data = labels.map((label, i) => ({ label, val: counts[label], color: CORES[i % CORES.length] }));
        tbodyQtd._sortCol = 'label'; // Ordenação padrão por Código
        tbodyQtd._sortAsc = true; // Crescente (2, 11, 12...)
        renderSortedRows(tbodyQtd, 'qtd');
    }

    // ── TABELA HORAS ──
    const tbodyHoras = document.getElementById('tabela-horas-corpo');
    if (tbodyHoras) {
        tbodyHoras._data = labels.map((label, i) => ({ label, val: horas[label], color: CORES[i % CORES.length] }));
        tbodyHoras._sortCol = 'label'; // Ordenação padrão por Código
        tbodyHoras._sortAsc = true; // Crescente (2, 11, 12...)
        renderSortedRows(tbodyHoras, 'horas');
    }

    // ── GRÁFICO PIZZA — QUANTIDADE ──
    const ctxQtd = document.getElementById('chart-qtd');
    if (ctxQtd) {
        if (chartQtd) chartQtd.destroy();
        chartQtd = new Chart(ctxQtd, {
            type: 'doughnut',
            data: {
                labels: labels,
                datasets: [{
                    data: labels.map(l => counts[l]),
                    backgroundColor: labels.map((_, i) => CORES[i % CORES.length]),
                    borderColor: 'rgba(255,255,255,0.25)',
                    borderWidth: 2,
                    hoverOffset: 8
                }]
            },
            options: {
                layout: { padding: { top: 55, bottom: 55, left: 90, right: 90 } },
                responsive: true,
                maintainAspectRatio: false,
                cutout: '60%',
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: ctx => {
                                const pct = totalQtd ? ((ctx.parsed / totalQtd) * 100).toFixed(1) : 0;
                                return ` ${pct}% (${ctx.parsed} ocorrências)`;
                            }
                        }
                    }
                }
            },
            plugins: [leaderLinePlugin]
        });
    }

    // ── GRÁFICO PIZZA — HORAS ──
    const ctxHoras = document.getElementById('chart-horas');
    if (ctxHoras) {
        if (chartHoras) chartHoras.destroy();
        chartHoras = new Chart(ctxHoras, {
            type: 'doughnut',
            data: {
                labels: labels,
                datasets: [{
                    data: labels.map(l => +horas[l].toFixed(2)),
                    backgroundColor: labels.map((_, i) => CORES[i % CORES.length]),
                    borderColor: 'rgba(255,255,255,0.25)',
                    borderWidth: 2,
                    hoverOffset: 8
                }]
            },
            options: {
                layout: { padding: { top: 55, bottom: 55, left: 90, right: 90 } },
                responsive: true,
                maintainAspectRatio: false,
                cutout: '60%',
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: ctx => {
                                const pct = totalHoras ? ((ctx.parsed / totalHoras) * 100).toFixed(1) : 0;
                                return ` ${pct}% (${ctx.parsed}h)`;
                            }
                        }
                    }
                }
            },
            plugins: [leaderLinePlugin]
        });
    }
}

// ══════════════════════════════════════════
// RELATÓRIO GERENCIAL
// ══════════════════════════════════════════
let relatorioAssetsCache = null;

function abrirModalRelatorio() {
    const modal = document.getElementById('modal-relatorio');
    const contagem = document.getElementById('relatorio-contagem');
    if (!modal) return;

    if (contagem) {
        const total = tabelaOcorrenciasData.length;
        contagem.textContent = `${total} registro${total !== 1 ? 's' : ''} filtrado${total !== 1 ? 's' : ''}`;
    }

    modal.classList.remove('hidden');
    gerarPreviaRelatorio();
}

function fecharModalRelatorio() {
    document.getElementById('modal-relatorio')?.classList.add('hidden');
}

function getRelatorioOpcoes() {
    return {
        indicadores: document.getElementById('rel-opt-indicadores')?.checked ?? true,
        filtros: document.getElementById('rel-opt-filtros')?.checked ?? true,
        qtd: document.getElementById('rel-opt-qtd')?.checked ?? true,
        tempo: document.getElementById('rel-opt-tempo')?.checked ?? true,
        tabela: document.getElementById('rel-opt-tabela')?.checked ?? true,
        graficos: document.getElementById('rel-opt-graficos')?.checked ?? false,
        observacoes: document.getElementById('rel-opt-observacoes')?.checked ?? false,
        fotos: document.getElementById('rel-opt-fotos')?.checked ?? false
    };
}

function formatarDataBR(data) {
    return data ? new Date(data + 'T00:00:00').toLocaleDateString('pt-BR') : '—';
}

function formatarHora(hora) {
    return hora ? String(hora).substring(0, 5) : '—';
}

function formatarHorasDecimais(valor) {
    const totalMin = Math.round((valor || 0) * 60);
    const hrs = Math.floor(totalMin / 60);
    const mins = totalMin % 60;
    return `${hrs} hora${hrs !== 1 ? 's' : ''} : ${mins} minuto${mins !== 1 ? 's' : ''}`;
}

function getDescricaoPeriodoRelatorio() {
    const range = getRangePeriodo(periodoAtual);
    if (filtrosAtivos.dataIni || filtrosAtivos.dataFim) {
        return `${filtrosAtivos.dataIni ? formatarDataBR(filtrosAtivos.dataIni) : 'início'} a ${filtrosAtivos.dataFim ? formatarDataBR(filtrosAtivos.dataFim) : 'hoje'}`;
    }
    if (!range) return 'Todos os períodos';
    return `${formatarDataBR(range.gte)} a ${formatarDataBR(range.lte)}`;
}

function getTituloRelatorio() {
    const titulos = {
        dia: 'RELATÓRIO DE OCORRÊNCIAS DO DIA',
        mes: 'RELATÓRIO MENSAL DE OCORRÊNCIAS',
        ano: 'RELATÓRIO ANUAL DE OCORRÊNCIAS',
        todos: 'RELATÓRIO GERAL DE OCORRÊNCIAS'
    };

    return titulos[periodoAtual] || 'RELATÓRIO DE OCORRÊNCIAS';
}

function getFiltrosRelatorio() {
    return [
        ['Período', getDescricaoPeriodoRelatorio()],
        ['Local', filtrosAtivos.local || 'Todos'],
        ['Código', filtrosAtivos.codigo || 'Todos'],
        ['Agente/Condutor', filtrosAtivos.condutor || 'Todos']
    ];
}

function ordenarOcorrenciasRelatorio(dados) {
    return [...dados].sort((a, b) => {
        let valA = a[tabelaOcorrenciasSortCol];
        let valB = b[tabelaOcorrenciasSortCol];

        if (tabelaOcorrenciasSortCol === 'numero_ocorrencia') {
            valA = parseInt(valA, 10) || 0;
            valB = parseInt(valB, 10) || 0;
            return tabelaOcorrenciasSortAsc ? valA - valB : valB - valA;
        }

        if (valA == null || valA === '') valA = '';
        if (valB == null || valB === '') valB = '';

        if (tabelaOcorrenciasSortCol === 'data') {
            valA = new Date(valA + 'T00:00:00');
            valB = new Date(valB + 'T00:00:00');
        }

        if (valA < valB) return tabelaOcorrenciasSortAsc ? -1 : 1;
        if (valA > valB) return tabelaOcorrenciasSortAsc ? 1 : -1;
        return 0;
    });
}

function calcularDadosRelatorio(dados) {
    const porCodigo = {};
    const porTempo = {};
    let abertas = 0;
    let fechadas = 0;
    let totalHoras = 0;

    dados.forEach(oc => {
        const codigo = oc.codigo_descricao || 'Sem código';
        const duracao = calcularDuracao(oc.hora_inicial, oc.hora_final);

        porCodigo[codigo] = (porCodigo[codigo] || 0) + 1;
        porTempo[codigo] = (porTempo[codigo] || 0) + duracao;
        totalHoras += duracao;

        if (oc.status === 'aberto') abertas++;
        else fechadas++;
    });

    const ordenarCodigo = (a, b) => {
        const numA = parseInt(a[0], 10) || 0;
        const numB = parseInt(b[0], 10) || 0;
        if (numA && numB && numA !== numB) return numA - numB;
        return a[0].localeCompare(b[0], 'pt-BR', { numeric: true, sensitivity: 'base' });
    };

    return {
        total: dados.length,
        abertas,
        fechadas,
        totalHoras,
        quantidadeCodigo: Object.entries(porCodigo).sort(ordenarCodigo),
        tempoCodigo: Object.entries(porTempo).sort(ordenarCodigo)
    };
}

function getResumoCodigoCombinado(resumo, incluirQtd = true, incluirTempo = true) {
    const qtdMap = new Map(resumo.quantidadeCodigo);
    const tempoMap = new Map(resumo.tempoCodigo);
    const codigos = [...new Set([...qtdMap.keys(), ...tempoMap.keys()])].sort((a, b) => {
        const numA = parseInt(a, 10) || 0;
        const numB = parseInt(b, 10) || 0;
        if (numA && numB && numA !== numB) return numA - numB;
        return a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' });
    });

    return codigos.map(codigo => {
        const linha = [codigo];
        if (incluirQtd) linha.push(qtdMap.get(codigo) || 0);
        if (incluirTempo) linha.push(formatarHorasDecimais(tempoMap.get(codigo) || 0));
        return linha;
    });
}

async function carregarAssetsRelatorio() {
    if (relatorioAssetsCache) return relatorioAssetsCache;

    try {
        const resp = await fetch('relatorio.js', { cache: 'force-cache' });
        const fonte = await resp.text();
        const logoMatch = fonte.match(/const _LOGO\s*=\s*"([^"]+)"/);
        const brasaoMatch = fonte.match(/const _BRASAO\s*=\s*"([^"]+)"/);
        relatorioAssetsCache = {
            logo: logoMatch ? logoMatch[1] : null,
            brasao: brasaoMatch ? brasaoMatch[1] : null
        };
    } catch (erro) {
        console.warn('Não foi possível carregar logos do relatorio.js:', erro);
        relatorioAssetsCache = { logo: null, brasao: null };
    }

    return relatorioAssetsCache;
}

function getGraficoImagem(canvasId) {
    const canvas = document.getElementById(canvasId);
    try {
        return canvas ? canvas.toDataURL('image/png') : null;
    } catch (erro) {
        return null;
    }
}

function gerarGraficoRelatorioAltaResolucao(labels, valores) {
    if (!window.Chart || !labels.length || !valores.some(val => val > 0)) return null;

    const canvas = document.createElement('canvas');
    canvas.width = 1800;
    canvas.height = 1300;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const chart = new Chart(canvas, {
        type: 'doughnut',
        data: {
            labels,
            datasets: [{
                data: valores,
                backgroundColor: labels.map((_, i) => CORES[i % CORES.length]),
                borderColor: '#ffffff',
                borderWidth: 6,
                hoverOffset: 0
            }]
        },
        options: {
            responsive: false,
            animation: false,
            layout: { padding: { top: 180, bottom: 180, left: 320, right: 320 } },
            cutout: '58%',
            plugins: {
                legend: { display: false },
                tooltip: { enabled: false },
                leaderLine: { labelScale: 3.2 }
            }
        },
        plugins: [leaderLinePlugin]
    });

    chart.update();
    const imagem = canvas.toDataURL('image/png', 1);
    chart.destroy();
    return imagem;
}

async function gerarPreviaRelatorio() {
    const preview = document.getElementById('relatorio-preview');
    if (!preview) return;

    const opcoes = getRelatorioOpcoes();
    const dados = ordenarOcorrenciasRelatorio(tabelaOcorrenciasData);
    const resumo = calcularDadosRelatorio(dados);
    const assets = await carregarAssetsRelatorio();
    const geradoEm = new Date().toLocaleString('pt-BR');
    const usuario = userLabel?.textContent || '—';
    const tituloRelatorio = getTituloRelatorio();

    if (dados.length === 0) {
        preview.innerHTML = '<div class="relatorio-preview-empty">Nenhuma ocorrência encontrada para os filtros atuais.</div>';
        return;
    }

    const filtrosHtml = getFiltrosRelatorio().map(([label, valor]) => `
        <tr><th>${escapeHtml(label)}</th><td>${escapeHtml(valor)}</td></tr>
    `).join('');

    const indicadoresHtml = `
        <div class="relatorio-kpis">
            <div class="relatorio-kpi"><span>Total</span><strong>${resumo.total}</strong></div>
            <div class="relatorio-kpi"><span>Total de horas</span><strong>${escapeHtml(formatarHorasDecimais(resumo.totalHoras))}</strong></div>
        </div>
    `;

    const resumoCodigoHeaders = ['Código'];
    if (opcoes.qtd) resumoCodigoHeaders.push('Quantidade');
    if (opcoes.tempo) resumoCodigoHeaders.push('Tempo');
    const resumoCodigoRows = getResumoCodigoCombinado(resumo, opcoes.qtd, opcoes.tempo);
    const resumoCodigoHtml = `
        <table>
            <thead><tr>${resumoCodigoHeaders.map(h => `<th>${h}</th>`).join('')}</tr></thead>
            <tbody>${resumoCodigoRows.map(row => `<tr>${row.map(cell => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('')}</tbody>
        </table>
    `;

    const tabelaHtml = `
        <table>
            <thead><tr>
                <th>Nº</th><th>Data</th><th>Código</th><th>Local</th><th>Viatura</th>
                <th>Condutor</th><th>Apoio</th><th>Início</th><th>Fim</th><th>Status</th>
                ${opcoes.observacoes ? '<th>Observação</th>' : ''}
                ${opcoes.fotos ? '<th>Fotos</th>' : ''}
            </tr></thead>
            <tbody>${dados.map(oc => {
                const fotos = Array.isArray(oc.fotos_urls) ? oc.fotos_urls : (oc.fotos_urls ? [oc.fotos_urls] : []);
                return `<tr>
                    <td>${escapeHtml(oc.numero_ocorrencia || '—')}</td>
                    <td>${escapeHtml(formatarDataBR(oc.data))}</td>
                    <td>${escapeHtml(oc.codigo_descricao || '—')}</td>
                    <td>${escapeHtml(oc.local || '—')}</td>
                    <td>${escapeHtml(oc.id_viatura_vinculada || '—')}</td>
                    <td>${escapeHtml(oc.condutor || '—')}</td>
                    <td>${escapeHtml(oc.apoio || '—')}</td>
                    <td>${escapeHtml(formatarHora(oc.hora_inicial))}</td>
                    <td>${escapeHtml(formatarHora(oc.hora_final))}</td>
                    <td>${escapeHtml(oc.status || '—')}</td>
                    ${opcoes.observacoes ? `<td>${escapeHtml(oc.observacao || '—')}</td>` : ''}
                    ${opcoes.fotos ? `<td>${fotos.length || '—'}</td>` : ''}
                </tr>`;
            }).join('')}</tbody>
        </table>
    `;

    const graficoQtd = getGraficoImagem('chart-qtd');
    const graficoHoras = getGraficoImagem('chart-horas');
    const graficosHtml = `
        <div class="relatorio-chart-grid">
            ${graficoQtd ? `<div><h4>Quantidade percentual</h4><img src="${graficoQtd}" alt="Gráfico de quantidade"></div>` : ''}
            ${graficoHoras ? `<div><h4>Tempo percentual</h4><img src="${graficoHoras}" alt="Gráfico de tempo"></div>` : ''}
        </div>
    `;
    const [logoSize, brasaoSize] = await Promise.all([
        getImgSizeRelatorio(assets.logo),
        getImgSizeRelatorio(assets.brasao)
    ]);
    const altLogos = 14;
    const logoW = assets.logo ? (logoSize.w / logoSize.h) * altLogos : 0;
    const brasaoW = assets.brasao ? (brasaoSize.w / brasaoSize.h) * altLogos : 0;

    preview.innerHTML = `
        <div class="relatorio-doc-header">
            <div>${assets.logo ? `<img class="logo-preview" src="${assets.logo}" alt="Logo" style="width:${logoW}mm;height:${altLogos}mm;">` : ''}</div>
            <div class="relatorio-doc-title">
                <strong>PREFEITURA DE JACAREÍ</strong>
                <span>Secretaria de Mobilidade Urbana</span>
            </div>
            <div class="brasao-preview">${assets.brasao ? `<img src="${assets.brasao}" alt="Brasão" style="width:${brasaoW}mm;height:${altLogos}mm;">` : ''}</div>
        </div>
        <div class="relatorio-doc-box-title">${escapeHtml(tituloRelatorio)}</div>
        <table>
            <tbody>
                <tr><th>Gerado em</th><td>${escapeHtml(geradoEm)}</td></tr>
                <tr><th>Usuário</th><td>${escapeHtml(usuario)}</td></tr>
            </tbody>
        </table>
        ${opcoes.filtros ? `<h4>Filtros aplicados</h4><table><tbody>${filtrosHtml}</tbody></table>` : ''}
        ${opcoes.indicadores ? `<h4>Indicadores gerais</h4>${indicadoresHtml}` : ''}
        ${opcoes.qtd || opcoes.tempo ? `<h4>Resumo por código</h4>${resumoCodigoHtml}` : ''}
        ${opcoes.graficos ? `<h4>Gráficos percentuais</h4>${graficosHtml}` : ''}
        ${opcoes.tabela ? `<h4>Tabela detalhada de ocorrências</h4>${tabelaHtml}` : ''}
    `;
}

function adicionarLoadingRelatorio(texto) {
    const loadingDiv = document.createElement('div');
    loadingDiv.id = 'loading-pdf';
    loadingDiv.style.cssText = 'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);background:rgba(0,0,0,0.92);color:#fff;padding:22px 30px;border-radius:10px;z-index:9999;font-weight:bold;text-align:center;font-family:Arial,sans-serif;font-size:15px;';
    loadingDiv.innerText = texto;
    document.body.appendChild(loadingDiv);
    return loadingDiv;
}

async function getImgSizeRelatorio(src) {
    return new Promise(resolve => {
        if (!src) return resolve({ w: 1, h: 1 });
        const img = new Image();
        img.onload = () => resolve({ w: img.naturalWidth || 1, h: img.naturalHeight || 1 });
        img.onerror = () => resolve({ w: 1, h: 1 });
        img.src = src;
    });
}

async function baixarPDFRelatorio() {
    if (!window.jspdf?.jsPDF) {
        alert('Biblioteca jsPDF não carregada. Verifique a conexão com a internet e tente novamente.');
        return;
    }

    const dados = ordenarOcorrenciasRelatorio(tabelaOcorrenciasData);
    if (dados.length === 0) {
        alert('Nenhuma ocorrência encontrada para os filtros atuais.');
        return;
    }

    const loader = adicionarLoadingRelatorio('Gerando PDF...\nAguarde um momento.');

    try {
        const opcoes = getRelatorioOpcoes();
        const resumo = calcularDadosRelatorio(dados);
        const assets = await carregarAssetsRelatorio();
        const tituloRelatorio = getTituloRelatorio();
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

        const margemX = 15;
        const larguraPagina = 210;
        const alturaPagina = 297;
        const larguraUtil = larguraPagina - (margemX * 2);
        let posY = 15;

        const checkPageBreak = altura => {
            if (posY + altura > alturaPagina - 12) {
                doc.addPage();
                posY = 15;
            }
        };

        const texto = (valor) => String(valor ?? '—');
        const addTituloSecao = titulo => {
            checkPageBreak(10);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(10);
            doc.setTextColor(0, 0, 0);
            doc.text(titulo.toUpperCase(), margemX, posY);
            posY += 5;
        };

        const addTabelaSimples = (headers, rows, widths, opts = {}) => {
            const lineH = 3.4;
            const pad = 1.6;
            const startX = opts.x ?? margemX;
            const totalWidth = opts.totalWidth ?? widths.reduce((s, w) => s + w, 0);
            const normalizedWidths = (() => {
                if (opts.keepWidths) return widths;
                const soma = widths.reduce((s, w) => s + w, 0);
                if (Math.abs(soma - totalWidth) < 0.01) return widths;
                return widths.map(w => (w / soma) * totalWidth);
            })();
            const bottomY = opts.bottomY ?? (alturaPagina - 12);
            const afterSpacing = opts.afterSpacing ?? 5;
            const headerH = 6;

            const renderHeader = () => {
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(7);
                doc.setFillColor(240, 240, 240);
                doc.rect(startX, posY, totalWidth, headerH, 'F');
                let x = startX;
                headers.forEach((h, i) => {
                    doc.rect(x, posY, normalizedWidths[i], headerH);
                    doc.text(String(h), x + pad, posY + 4);
                    x += normalizedWidths[i];
                });
                posY += headerH;
            };

            renderHeader();
            rows.forEach(row => {
                doc.setFont('helvetica', 'normal');
                doc.setFontSize(6.5);
                const linhas = row.map((cell, i) => doc.splitTextToSize(texto(cell), normalizedWidths[i] - (pad * 2)));
                const altura = Math.max(...linhas.map(l => l.length)) * lineH + pad * 2;
                if (posY + altura > bottomY) {
                    doc.addPage();
                    posY = 15;
                    renderHeader();
                }
                let x = startX;
                linhas.forEach((cellLines, i) => {
                    doc.rect(x, posY, normalizedWidths[i], altura);
                    doc.text(cellLines, x + pad, posY + pad + 2.2);
                    x += normalizedWidths[i];
                });
                posY += altura;
            });
            posY += afterSpacing;
        };

        const addResumoComGrafico = (titulo, headers, rows, widths, graficoImgs = []) => {
            addTituloSecao(titulo);

            const graficosValidos = graficoImgs.filter(Boolean);
            if (graficosValidos.length === 0) {
                addTabelaSimples(headers, rows, widths, { totalWidth: larguraUtil, keepWidths: true });
                return;
            }

            addTabelaSimples(headers, rows, widths, { totalWidth: larguraUtil, keepWidths: true });

            const titulosGraficos = ['Quantidade percentual', 'Tempo percentual'];
            const graficoW = 150;
            const graficoH = 108;
            const startX = margemX + (larguraUtil - graficoW) / 2;

            graficosValidos.forEach((img, idx) => {
                if (posY + graficoH + 9 > alturaPagina - 12) {
                    doc.addPage();
                    posY = 15;
                }

                doc.setFont('helvetica', 'bold');
                doc.setFontSize(9);
                doc.setTextColor(0, 0, 0);
                doc.text(titulosGraficos[idx] || 'Gráfico percentual', larguraPagina / 2, posY, { align: 'center' });
                posY += 4;
                doc.addImage(img, 'PNG', startX, posY, graficoW, graficoH);
                posY += graficoH + 8;
            });
        };

        const addIndicadoresCards = () => {
            addTituloSecao('Indicadores gerais');
            checkPageBreak(20);

            const cards = [
                ['Total', resumo.total],
                ['Total de horas', formatarHorasDecimais(resumo.totalHoras)]
            ];
            const cardH = 16;
            const gap = 6;
            let x = margemX;

            cards.forEach(([label, valor]) => {
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(14);
                const valorW = doc.getTextWidth(String(valor));
                const cardW = Math.max(52, valorW + 8);
                doc.setDrawColor(214, 214, 214);
                doc.rect(x, posY, cardW, cardH);
                doc.setFont('helvetica', 'normal');
                doc.setFontSize(7);
                doc.setTextColor(85, 85, 85);
                doc.text(String(label).toUpperCase(), x + 3, posY + 5);
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(14);
                doc.setTextColor(0, 0, 0);
                doc.text(String(valor), x + 3, posY + 12);
                x += cardW + gap;
            });

            posY += cardH + 5;
        };

        const [logoSize, brasaoSize] = await Promise.all([
            getImgSizeRelatorio(assets.logo),
            getImgSizeRelatorio(assets.brasao)
        ]);

        const headerMargemX = margemX;
        const headerLarguraUtil = larguraPagina - (headerMargemX * 2);
        const altLogos = 14;
        if (assets.logo) {
            const logoW = (logoSize.w / logoSize.h) * altLogos;
            doc.addImage(assets.logo, 'PNG', headerMargemX, posY, logoW, altLogos);
        }
        if (assets.brasao) {
            const brasaoW = (brasaoSize.w / brasaoSize.h) * altLogos;
            doc.addImage(assets.brasao, 'PNG', larguraPagina - headerMargemX - brasaoW, posY, brasaoW, altLogos);
        }

        const centroY = posY + altLogos / 2;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(13);
        doc.setTextColor(0, 0, 0);
        doc.text('PREFEITURA DE JACAREÍ', larguraPagina / 2, centroY - 1.5, { align: 'center' });
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(11);
        doc.text('Secretaria de Mobilidade Urbana', larguraPagina / 2, centroY + 3.5, { align: 'center' });
        posY += 20;

        doc.setDrawColor(136, 136, 136);
        doc.setLineWidth(0.4);
        doc.rect(headerMargemX, posY, headerLarguraUtil, 8);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
        doc.text(tituloRelatorio, larguraPagina / 2, posY + 5.5, { align: 'center' });
        posY += 14;

        addTabelaSimples(
            ['Campo', 'Valor'],
            [
                ['Gerado em', new Date().toLocaleString('pt-BR')],
                ['Usuário', userLabel?.textContent || '—']
            ],
            [35, larguraUtil - 35]
        );

        if (opcoes.filtros) {
            addTituloSecao('Filtros aplicados');
            addTabelaSimples(['Filtro', 'Valor'], getFiltrosRelatorio(), [35, larguraUtil - 35]);
        }

        if (opcoes.indicadores) {
            addIndicadoresCards();
        }

        const qtdMapGrafico = new Map(resumo.quantidadeCodigo);
        const tempoMapGrafico = new Map(resumo.tempoCodigo);
        const labelsGraficos = [...new Set([...qtdMapGrafico.keys(), ...tempoMapGrafico.keys()])].sort((a, b) => {
            const numA = parseInt(a, 10) || 0;
            const numB = parseInt(b, 10) || 0;
            if (numA && numB && numA !== numB) return numA - numB;
            return a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' });
        });
        const graficoQtd = opcoes.graficos
            ? gerarGraficoRelatorioAltaResolucao(labelsGraficos, labelsGraficos.map(codigo => Number(qtdMapGrafico.get(codigo) || 0)))
            : null;
        const graficoHoras = opcoes.graficos
            ? gerarGraficoRelatorioAltaResolucao(labelsGraficos, labelsGraficos.map(codigo => Number(tempoMapGrafico.get(codigo) || 0)))
            : null;

        if (opcoes.qtd || opcoes.tempo) {
            const headersResumo = ['Código'];
            const widthsResumo = [105];
            if (opcoes.qtd) {
                headersResumo.push('Quantidade');
                widthsResumo.push(20);
            }
            if (opcoes.tempo) {
                headersResumo.push('Tempo');
                widthsResumo.push(55);
            }

            addResumoComGrafico(
                'Resumo por código',
                headersResumo,
                getResumoCodigoCombinado(resumo, opcoes.qtd, opcoes.tempo),
                widthsResumo,
                [graficoQtd, graficoHoras]
            );
        }

        if (opcoes.graficos && !opcoes.qtd && !opcoes.tempo) {
            addTituloSecao('Gráficos percentuais');
            checkPageBreak(80);
            if (graficoQtd) doc.addImage(graficoQtd, 'PNG', margemX, posY, 92, 70);
            if (graficoHoras) doc.addImage(graficoHoras, 'PNG', margemX + 98, posY, 92, 70);
            posY += 76;
        }

        if (opcoes.tabela) {
            addTituloSecao('Tabela detalhada de ocorrências');
            const headers = ['Nº', 'Data', 'Código', 'Local', 'VTR', 'Condutor', 'Apoio', 'Início', 'Fim', 'Status'];
            const widths = [10, 15, 30, 36, 15, 19, 19, 11, 11, 14];
            const rows = dados.map(oc => [
                oc.numero_ocorrencia || '—',
                formatarDataBR(oc.data),
                oc.codigo_descricao || '—',
                oc.local || '—',
                oc.id_viatura_vinculada || '—',
                oc.condutor || '—',
                oc.apoio || '—',
                formatarHora(oc.hora_inicial),
                formatarHora(oc.hora_final),
                oc.status || '—'
            ]);
            addTabelaSimples(headers, rows, widths);
        }

        if (opcoes.observacoes) {
            addTituloSecao('Observações');
            const rows = dados
                .filter(oc => oc.observacao)
                .map(oc => [oc.numero_ocorrencia || '—', oc.observacao]);
            addTabelaSimples(['Nº', 'Observação'], rows.length ? rows : [['—', 'Nenhuma observação nos registros filtrados.']], [18, larguraUtil - 18]);
        }

        if (opcoes.fotos) {
            addTituloSecao('Fotos');
            const rows = dados.map(oc => {
                const fotos = Array.isArray(oc.fotos_urls) ? oc.fotos_urls : (oc.fotos_urls ? [oc.fotos_urls] : []);
                return [oc.numero_ocorrencia || '—', fotos.length ? `${fotos.length} foto(s)` : '—'];
            });
            addTabelaSimples(['Nº', 'Fotos'], rows, [18, larguraUtil - 18]);
        }

        const dataArquivo = new Date().toISOString().slice(0, 10);
        doc.save(`Relatorio_Ocorrencias_${dataArquivo}.pdf`);
    } catch (erro) {
        console.error('Erro ao gerar relatório:', erro);
        alert('Erro ao gerar o relatório. Verifique o console do navegador.');
    } finally {
        loader.remove();
    }
}
