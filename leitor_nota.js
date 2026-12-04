// Leitura de notas fiscais / recibos (foto) para pré-preencher a despesa.
// O texto vem do OCR (Tesseract.js, feito no próprio celular/computador — a foto não sai do aparelho para isso).
(function (root) {
  const CATEGORIAS_CHAVE = [
    // [palavras (regex), grupo preferido -> nome da categoria]
    [/IMOLA/, { diversos: 'Posto Imola', empresa: 'Combustível', funcionario: 'Combustível' }],
    [/SEM\s*PARAR/, { diversos: 'Sem Parar (pedágio)', empresa: 'Pedágio', funcionario: 'Outros' }],
    [/BOLETO/, { diversos: 'Boletos' }],
    [/PED[AÁ]GIO|AUTOBAN|ECOVIAS|ARTERIS|AUTOPISTA|CONCESSION[AÁ]RIA|RODOVIA|PRA[CÇ]A DE|TARIFA|CCR\b|TRIUNFO|ECOSUL|VIAPAR/, { empresa: 'Pedágio', funcionario: 'Outros', diversos: 'Sem Parar (pedágio)' }],
    [/POSTO|COMBUST|GASOLINA|ETANOL|DIESEL|[ÁA]LCOOL|ABASTEC|PETROBRAS|IPIRANGA|SHELL|\bBR\b|LITRO|\bLTS?\b/, { empresa: 'Combustível', funcionario: 'Combustível', diversos: 'Posto Imola' }],
    [/HOTEL|HOT[EÉ]IS|POUSADA|HOSPEDAGEM|DI[AÁ]RIA|HOSPEDE|H[OÓ]SPEDE|INN\b|MOTEL|FLAT/, { empresa: 'Hospedagem', funcionario: 'Hospedagem' }],
    [/A[EÉ]REA|A[EÉ]REO|AIRLINES|LATAM|\bGOL\b|AZUL|PASSAGEM A|BILHETE A|VOO\b/, { empresa: 'Avião', funcionario: 'Avião', diversos: 'Avião compra antecipada' }],
    [/ESTACIONAMENTO|ESTAPAR|PARKING|PARK\b|ZONA AZUL/, { empresa: 'Diversos', funcionario: 'Outros' }],
    [/TELEFON|CELULAR|RECARGA|\bVIVO\b|\bCLARO\b|\bTIM\b/, { funcionario: 'Telefone', empresa: 'Diversos' }],
    [/UBER|99\s?(POP|T[AÁ]XI|APP)|T[AÁ]XI|TAXI/, { funcionario: 'Outros', empresa: 'Diversos' }],
    [/RESTAURANTE|LANCHONETE|PADARIA|PANIFICADORA|CAF[EÉ]|CHURRASCARIA|PIZZARIA|BAR\b|LANCHE|REFEI[CÇ]|ALIMENTA|BUFFET|GRILL|COZINHA|SORVETERIA|CONFEITARIA|SUBWAY|MC ?DONALD|BURGER|PRATO|REFRIGERANTE|EXECUTIVO/, { empresa: 'Alimentação', funcionario: 'Alimentação' }],
  ];

  const IGNORAR_DESCR = /CNPJ|CPF|CUPOM|EXTRATO|NFC|NF-?E|DANFE|DOCUMENTO|AUXILIAR|SAT\b|S[EÉ]RIE|EMISS|CONSUMIDOR|RUA |AV\.|AVENIDA|ROD |RODOVIA|^\W*$|TELEFONE|FONE|INSCRI|\bIE\b|\bIM\b|\d{2}[\/.-]\d{2}[\/.-]\d{2,4}/;

  function normal(t) {
    return String(t || '').normalize('NFC').replace(/\r/g, '').replace(/[|]/g, ' ').replace(/[ \t]+/g, ' ')
      // erros comuns do OCR dentro de números: O -> 0, l/I -> 1
      .replace(/(?<=\d)[Oo]|[Oo](?=[\d]*[,.]\d{2}\b)/g, '0')
      .replace(/(?<=\d)[lI](?=[\d,.])/g, '1')
      // "45 ,90" / "45. 90" / "45 90" depois de R$ -> "45,90"
      .replace(/(\d)\s*([,.])\s+(\d{2})(?!\d)/g, '$1$2$3')
      .replace(/(R\$\s*\d{1,4})\s(\d{2})(?!\d)/g, '$1,$2')
      // letras trocadas nos centavos: 45,S0 -> 45,50 · 12,B9 -> 12,89
      .replace(/(\d[,.])([\dOoSsBlI]{2})(?![\dA-Za-z])/g, (m, a, b) => a + b.replace(/[Oo]/g, '0').replace(/[Ss]/g, '5').replace(/B/g, '8').replace(/[lI]/g, '1'));
  }
  function paraNumero(s) {
    s = s.replace(/\s/g, '');
    // 1.234,56 | 1234,56 | 1234.56 (OCR às vezes troca vírgula por ponto)
    const m = s.match(/^(\d{1,3}(?:[.]\d{3})+|\d+)[,.](\d{2})$/);
    if (!m) return NaN;
    return Number(m[1].replace(/\./g, '') + '.' + m[2]);
  }
  const VALOR_RE = /(?:R\$\s*)?(\d{1,3}(?:\.\d{3})+[,.]\d{2}|\d+\s?[,.]\s?\d{2})(?!\d)/g;

  function valoresDaLinha(l) {
    const out = [];
    for (const m of l.matchAll(VALOR_RE)) {
      const v = paraNumero(m[1]);
      if (isFinite(v) && v > 0 && v < 100000) out.push(v);
    }
    return out;
  }

  function valorDe(linhas, re) {
    for (let i = linhas.length - 1; i >= 0; i--) {
      const L = linhas[i].toUpperCase();
      if (re.test(L)) {
        let vs = valoresDaLinha(linhas[i]);
        if (!vs.length && linhas[i + 1]) vs = valoresDaLinha(linhas[i + 1]);
        if (vs.length) return vs[vs.length - 1];
      }
    }
    return null;
  }
  // confere o total com os outros valores da nota: se "a pagar", "total" e "pago" discordam,
  // vale o valor que aparece em pelo menos dois deles (o OCR às vezes troca 0 por 8)
  function acharValor(linhas) {
    const v = acharValor1(linhas);
    if (v === null) return v;
    const outros = [
      valorDe(linhas, /VALOR\s*TOTAL(?!\s*DO\s*ITEM)|TOTAL\s*DA\s*(NOTA|CONTA)|V[LR]{1,2}\.?\s*TOTAL/),
      valorDe(linhas, /VALOR\s*(A\s*)?PAGAR|TOTAL\s*A\s*PAGAR/),
      valorDe(linhas, /CART[AÃ]O|CR[EÉ]DITO|D[EÉ]BITO|\bPIX\b|VALOR\s*PAGO/),
    ].filter((x) => x !== null);
    const igual = (a, b) => Math.abs(a - b) < 0.005;
    const contar = (x) => outros.filter((y) => igual(x, y)).length;
    if (contar(v) >= 2) return v;
    const maioria = outros.find((x) => !igual(x, v) && contar(x) >= 2);
    return maioria !== undefined ? maioria : v;
  }
  function acharValor1(linhas) {
    // pago em dinheiro com troco: total = pago - troco
    const pago = valorDe(linhas, /VALOR\s*PAGO|DINHEIRO|RECEBIDO/);
    const troco = valorDe(linhas, /TROCO/);
    const prioridades = [
      /VALOR\s*(A\s*)?PAGAR|TOTAL\s*A\s*PAGAR|VL\.?\s*A\s*PAGAR|VALOR\s*L[IÍ]QUIDO|TOTAL\s*L[IÍ]QUIDO/,
      /VALOR\s*TOTAL(?!\s*DO\s*ITEM)|TOTAL\s*DA\s*(NOTA|CONTA|NF)|VALOR\s*DA\s*NOTA|V[LR]{1,2}\.?\s*TOTAL|TOTAL\s*GERAL|TOTAL\s*R\$|^\s*TOTAL\b/,
      /\bTOTAL\b(?!\s*DE\s*ITENS)(?!.*ITEM)/,
      /VALOR\s*PAGO|TARIFA|VALOR\b/,
    ];
    for (const re of prioridades) {
      for (let i = linhas.length - 1; i >= 0; i--) {
        const L = linhas[i].toUpperCase();
        if (/SUBTOTAL|SUB TOTAL|DESCONTO|TROCO|QTD|TRIBUTOS|IMPOSTOS|LEI 12|APROX|ACR[EÉ]SCIMO|ITENS/.test(L)) continue;
        if (re.test(L)) {
          let vs = valoresDaLinha(linhas[i]);
          if (!vs.length && linhas[i + 1] && !/TROCO|DESCONTO|CNPJ|CPF/i.test(linhas[i + 1])) vs = valoresDaLinha(linhas[i + 1]); // valor na linha de baixo
          if (vs.length) {
            const v = vs[vs.length - 1];
            // "VALOR PAGO" com troco não é o valor da despesa
            if (/VALOR\s*PAGO|DINHEIRO/.test(L) && troco && pago && Math.abs(v - pago) < 0.005) return Math.round((pago - troco) * 100) / 100;
            return v;
          }
        }
      }
    }
    // sem palavra-chave: maior valor da nota
    const todos = linhas.filter((l) => !/TROCO|CNPJ|CPF/i.test(l)).flatMap(valoresDaLinha);
    return todos.length ? Math.max(...todos) : null;
  }

  function acharData(texto, hojeISO) {
    const hoje = hojeISO ? new Date(hojeISO + 'T12:00:00') : new Date();
    const limiteAntigo = new Date(hoje); limiteAntigo.setFullYear(hoje.getFullYear() - 2);
    const datas = [];
    for (const m of texto.matchAll(/(\d{1,2})\s?[\/.-]\s?(\d{1,2})\s?[\/.-]\s?(\d{4}|\d{2})(?!\d)/g)) {
      let [, d, mo, y] = m;
      if (+d > 31 && /^[689]\d$/.test(d)) d = '0' + d[1]; // OCR leu 0 como 8/6/9
      if (+mo > 12 && /^[689]\d$/.test(mo)) mo = '0' + mo[1];
      d = +d; mo = +mo; y = +y;
      if (y < 100) y += 2000;
      if (mo < 1 || mo > 12 || d < 1 || d > 31) continue;
      const dt = new Date(y, mo - 1, d, 12);
      if (dt.getMonth() !== mo - 1) continue;
      if (dt > new Date(hoje.getTime() + 86400000) || dt < limiteAntigo) continue;
      datas.push(dt);
    }
    if (!datas.length) return null;
    // prefere a data ao lado de "EMISSÃO"/"DATA"; depois a que vem com horário; senão a primeira
    const linhaDe = (re) => { for (const l of texto.split('\n')) if (re.test(l.toUpperCase())) { const d = acharData(l.replace(re, ' '), hojeISO); if (d) return d; } return null; };
    if (!acharData._dentro) {
      acharData._dentro = true;
      try {
        const emissao = linhaDe(/EM[1IL]?ISS[AÃ]O|EMITID|DT\.?\s*EMIS|DATA\s*(DE\s*)?EMIS/) || linhaDe(/\bDATA\b|\bDT\b/);
        if (emissao) return emissao;
        const comHora = texto.match(/(\d{1,2}\/\d{1,2}\/\d{2,4})\s+\d{1,2}:\d{2}/);
        if (comHora) { const d = acharData(comHora[1], hojeISO); if (d) return d; }
      } finally { acharData._dentro = false; }
    }
    const dt = datas[0]; // a primeira data costuma ser a de emissão
    return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
  }

  function acharEstabelecimento(linhas) {
    for (const l of linhas.slice(0, 8)) {
      const t = l.trim();
      const letras = (t.match(/[A-Za-zÀ-ÿ]/g) || []).length;
      if (letras < 4 || IGNORAR_DESCR.test(t.toUpperCase())) continue;
      if (letras / t.length < 0.55) continue; // muita sujeira do OCR
      return t.replace(/\s+(LTDA|ME|EPP|EIRELI|S\/?A)\.?$/i, '').replace(/[^\wÀ-ÿ&.,'\- ]/g, '').trim().slice(0, 60);
    }
    return '';
  }

  // CNPJ do emitente (confere os dígitos verificadores)
  function cnpjValido(c) {
    if (!/^\d{14}$/.test(c) || /^(\d)\1+$/.test(c)) return false;
    const dv = (base) => { let s = 0, p = base.length - 7; for (const ch of base) { s += +ch * p--; if (p < 2) p = 9; } const r = s % 11; return r < 2 ? 0 : 11 - r; };
    const b = c.slice(0, 12), d1 = dv(b), d2 = dv(b + d1);
    return c.endsWith(String(d1) + d2);
  }
  function acharCnpj(texto) {
    const cands = [];
    for (const m of texto.matchAll(/(\d{2})\s?[.,]?\s?(\d{3})\s?[.,]?\s?(\d{3})\s?[\/|l1I]?\s?(\d{4})\s?[-–.]?\s?(\d{2})(?!\d)/g)) {
      const c = m.slice(1).join('');
      if (cnpjValido(c)) cands.push({ c, cnpjLinha: /CNPJ/i.test(texto.slice(Math.max(0, m.index - 25), m.index)) });
    }
    if (!cands.length) return null;
    return (cands.find((x) => x.cnpjLinha) || cands[0]).c; // o primeiro CNPJ costuma ser o do emitente
  }
  // chave de acesso de 44 números impressa no cupom / DANFE (em blocos de 4)
  function acharChave(texto) {
    const so = texto.replace(/[ \t.]/g, '');
    for (const m of so.matchAll(/\d{44}/g)) if (chaveOk(m[0])) return m[0];
    const ls = texto.split('\n').map((l) => l.replace(/\D/g, ''));
    for (let i = 0; i < ls.length; i++) {
      if (ls[i].length === 44 && chaveOk(ls[i])) return ls[i];
      const junto = ls[i] + (ls[i + 1] || ''); // chave impressa em duas linhas
      if (ls[i].length >= 16 && junto.length === 44 && chaveOk(junto)) return junto;
    }
    return null;
  }
  function chaveOk(ch) {
    let soma = 0, peso = 2;
    for (let i = 42; i >= 0; i--) { soma += +ch[i] * peso; peso = peso === 9 ? 2 : peso + 1; }
    const r = soma % 11; return (r < 2 ? 0 : 11 - r) === +ch[43] && +ch.slice(0, 2) >= 11 && +ch.slice(0, 2) <= 53;
  }

  function sugerirCategoria(texto, grupo) {
    // endereços de site (www.sef.sc.gov.br…) não contam: "BR" ali não é posto BR
    const T = texto.replace(/(https?:\/\/|www\.)\S+|\S+\.gov\.br\S*/gi, ' ').toUpperCase();
    for (const [re, mapa] of CATEGORIAS_CHAVE) {
      if (re.test(T)) return mapa[grupo] || null;
    }
    return null;
  }

  // Interpreta o texto lido da nota
  function interpretar(texto, grupo = 'empresa', hojeISO) {
    const t = normal(texto);
    const linhas = t.split('\n').map((l) => l.trim()).filter(Boolean);
    return {
      data: acharData(t, hojeISO),
      valor: acharValor(linhas),
      descricao: acharEstabelecimento(linhas),
      categoria: sugerirCategoria(t, grupo),
      cnpj: acharCnpj(t),
      chave: acharChave(t),
    };
  }

  // ----- OCR no navegador -----
  let _tess = null, _worker = null;
  function carregarTesseract() {
    if (root.Tesseract) return Promise.resolve(root.Tesseract);
    if (_tess) return _tess;
    _tess = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
      s.onload = () => res(root.Tesseract); s.onerror = () => { _tess = null; rej(new Error('Não foi possível carregar o leitor de notas (verifique a internet).')); };
      document.head.appendChild(s);
    });
    return _tess;
  }
  // Prepara a foto: corrige a orientação, aumenta foto pequena, tons de cinza com contraste
  // e (2ª tentativa) preto e branco por região — ajuda muito em cupom térmico apagado ou com sombra.
  async function carregarBitmap(file) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { return createImageBitmap(file); }
  }
  function desenhar(bmp, giro = 0) {
    const maxLado = 2400, minLado = 1100;
    let k = Math.min(1, maxLado / Math.max(bmp.width, bmp.height));
    if (Math.min(bmp.width, bmp.height) * k < minLado) k = Math.min(2.5, minLado / Math.min(bmp.width, bmp.height));
    const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
    const c = document.createElement('canvas');
    const deitado = giro % 180 !== 0;
    c.width = deitado ? h : w; c.height = deitado ? w : h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.translate(c.width / 2, c.height / 2); g.rotate((giro * Math.PI) / 180);
    g.filter = 'grayscale(1) contrast(1.35)';
    g.drawImage(bmp, -w / 2, -h / 2, w, h);
    return c;
  }
  // limiarização adaptativa (Bradley): cada ponto comparado com a média da vizinhança
  function pretoEBranco(c) {
    const g = c.getContext('2d', { willReadFrequently: true });
    const { width: w, height: h } = c;
    const img = g.getImageData(0, 0, w, h), px = img.data;
    const cinza = new Uint8ClampedArray(w * h);
    for (let i = 0, j = 0; j < cinza.length; i += 4, j++) cinza[j] = (px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114) | 0;
    const soma = new Float64Array((w + 1) * (h + 1));
    for (let y = 1; y <= h; y++) { let lin = 0; for (let x = 1; x <= w; x++) { lin += cinza[(y - 1) * w + x - 1]; soma[y * (w + 1) + x] = soma[(y - 1) * (w + 1) + x] + lin; } }
    const r = Math.max(8, Math.round(Math.min(w, h) / 24)), t = 0.13;
    for (let y = 0; y < h; y++) {
      const y1 = Math.max(0, y - r), y2 = Math.min(h - 1, y + r);
      for (let x = 0; x < w; x++) {
        const x1 = Math.max(0, x - r), x2 = Math.min(w - 1, x + r);
        const n = (x2 - x1 + 1) * (y2 - y1 + 1);
        const s = soma[(y2 + 1) * (w + 1) + x2 + 1] - soma[y1 * (w + 1) + x2 + 1] - soma[(y2 + 1) * (w + 1) + x1] + soma[y1 * (w + 1) + x1];
        const v = cinza[y * w + x] * n <= s * (1 - t) ? 0 : 255, k = (y * w + x) * 4;
        px[k] = px[k + 1] = px[k + 2] = v;
      }
    }
    const c2 = document.createElement('canvas'); c2.width = w; c2.height = h;
    c2.getContext('2d').putImageData(img, 0, 0);
    return c2;
  }
  async function prepararImagem(file) { return desenhar(await carregarBitmap(file)); }

  async function obterWorker(aoProgresso) {
    const T = await carregarTesseract();
    if (!_worker) {
      _worker = await T.createWorker('por', 1, {
        logger: (m) => { if (_worker && _worker._aoProgresso && m.status === 'recognizing text') _worker._aoProgresso(m.progress); },
      });
      // PSM 4: uma coluna de texto de tamanhos variados — o formato do cupom fiscal
      await _worker.setParameters({ tessedit_pageseg_mode: '4', preserve_interword_spaces: '1' });
    }
    _worker._aoProgresso = aoProgresso;
    return _worker;
  }
  // nota de 0 a 100 para escolher a melhor leitura
  function pontuar(texto, conf) {
    const r = interpretar(texto);
    return (conf || 0) + (r.valor ? 25 : 0) + (r.data ? 10 : 0) + (r.cnpj ? 10 : 0) + (r.chave ? 10 : 0);
  }
  async function lerImagem(file, aoProgresso) {
    const w = await obterWorker();
    const bmp = await carregarBitmap(file);
    const tentativas = [
      ['normal', () => desenhar(bmp, 0)],
      ['preto e branco', () => pretoEBranco(desenhar(bmp, 0))],
      ['girada', () => desenhar(bmp, bmp.width > bmp.height ? 90 : 0)], // foto do cupom deitada
      ['girada ao contrário', () => desenhar(bmp, bmp.width > bmp.height ? 270 : 180)],
    ];
    let melhor = null;
    for (let i = 0; i < tentativas.length; i++) {
      const [, fazer] = tentativas[i];
      if (i === 2 && bmp.width <= bmp.height && melhor && melhor.conf > 40) break; // em pé e legível: não precisa girar
      w._aoProgresso = aoProgresso ? (p) => aoProgresso((i + p) / (melhor && melhor.bom ? i + 1 : tentativas.length)) : null;
      const { data } = await w.recognize(fazer());
      const texto = data.text || '';
      const nota = pontuar(texto, data.confidence);
      const r = interpretar(texto);
      const atual = { texto, conf: data.confidence, nota, bom: !!(r.valor && r.data && data.confidence >= 60) };
      if (!melhor || atual.nota > melhor.nota) melhor = atual;
      if (melhor.bom) break; // já achou valor e data com boa confiança
    }
    if (aoProgresso) aoProgresso(1);
    return melhor ? melhor.texto : '';
  }

  // ----- PDF: usa o texto do próprio arquivo (nota eletrônica) ou lê a imagem da 1ª página (digitalizada) -----
  const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
  let _pdfjs = null;
  function carregarPdfJs() {
    if (root.pdfjsLib) return Promise.resolve(root.pdfjsLib);
    if (_pdfjs) return _pdfjs;
    _pdfjs = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = PDFJS + 'pdf.min.js';
      s.onload = () => res(root.pdfjsLib); s.onerror = () => { _pdfjs = null; rej(new Error('Não foi possível carregar o leitor de PDF.')); };
      document.head.appendChild(s);
    });
    return _pdfjs;
  }
  async function lerPdf(file, aoProgresso) {
    const pdfjs = await carregarPdfJs();
    if (!pdfjs.GlobalWorkerOptions.workerSrc) pdfjs.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js';
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const pagina = await doc.getPage(1);
    // 1) texto embutido, montado linha a linha
    const tc = await pagina.getTextContent();
    const linhas = new Map();
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const y = Math.round(it.transform[5] / 3) * 3;
      if (!linhas.has(y)) linhas.set(y, []);
      linhas.get(y).push([it.transform[4], it.str]);
    }
    const texto = [...linhas.entries()].sort((a, b) => b[0] - a[0])
      .map(([, its]) => its.sort((a, b) => a[0] - b[0]).map((x) => x[1]).join(' ')).join('\n');
    if ((texto.match(/[A-Za-zÀ-ÿ0-9]/g) || []).length > 40) return texto;
    // 2) PDF só com imagem: desenha a página e lê como foto
    const vp = pagina.getViewport({ scale: 2.2 });
    const c = document.createElement('canvas');
    c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    await pagina.render({ canvasContext: g, viewport: vp }).promise;
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    return lerImagem(new File([blob], 'pagina1.png', { type: 'image/png' }), aoProgresso);
  }
  async function lerArquivo(file, aoProgresso) {
    const pdf = /pdf/i.test(file.type || '') || /\.pdf$/i.test(file.name || '');
    return pdf ? lerPdf(file, aoProgresso) : lerImagem(file, aoProgresso);
  }

  const api = { interpretar, lerImagem, lerPdf, lerArquivo, sugerirCategoria, carregarPdfJs };
  if (typeof module !== 'undefined') module.exports = api; else root.LeitorNota = api;
})(typeof window !== 'undefined' ? window : globalThis);
