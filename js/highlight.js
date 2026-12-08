"use strict";
// Tiny, dependency-free syntax highlighter.
// Builds DOM nodes with textContent only, so code can never run as HTML.
// Usage: CHHighlight(sourceString, "js") -> DocumentFragment
(function () {
  const kw = (s) => "\\b(?:" + s.trim().split(/\s+/).join("|") + ")\\b";

  const JS_KW = kw("async await break case catch class const continue debugger default delete do else export extends finally for from function if import in instanceof let new of return static super switch this throw try typeof var void while with yield as get set");
  const TS_KW = kw("async await break case catch class const continue declare default delete do else enum export extends finally for from function if implements import in instanceof interface let namespace new of private protected public readonly return static super switch this throw try type typeof var void while yield as abstract keyof is");
  const PY_KW = kw("and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case self cls");
  const C_KW = kw("auto break case catch char class const constexpr continue default delete do double else enum explicit extern float for friend goto if inline int long namespace new operator private protected public register return short signed sizeof static struct switch template this throw try typedef typename union unsigned using virtual void volatile while nullptr bool string vector map");
  const JAVA_KW = kw("abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for if implements import instanceof int interface long native new package private protected public return short static super switch synchronized this throw throws transient try void volatile while var record");
  const GO_KW = kw("break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var");
  const RUST_KW = kw("as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait type unsafe use where while");
  const PHP_KW = kw("abstract and array as break case catch class clone const continue declare default do echo else elseif empty extends final finally fn for foreach function global if implements include instanceof interface isset namespace new or print private protected public require return static switch this throw trait try unset use var while yield");
  const SH_KW = kw("if then else elif fi for while until do done case esac function in select time return exit break continue export local readonly alias unset sudo echo cd ls cat grep sed awk npm npx git pip curl cp mv rm mkdir chmod chown docker");
  const SQL_KW = "\\b(?:" + "select from where insert into values update set delete create alter drop table index view join left right inner outer full cross on as and or not null is in like between group by order having limit offset union all distinct primary key foreign references default unique check constraint case when then else end exists returning begin commit rollback".split(" ").map((w) => "[" + w[0].toUpperCase() + w[0] + "]" + w.slice(1).split("").map((c) => "[" + c.toUpperCase() + c + "]").join("")).join("|") + ")\\b";
  const LITERALS = kw("true false null undefined NaN Infinity None True False nil NULL");

  const STR_C = "\"(?:[^\"\\\\\\n]|\\\\.)*\"|'(?:[^'\\\\\\n]|\\\\.)*'";
  const STR_JS = STR_C + "|`(?:[^`\\\\]|\\\\.)*`";
  const STR_PY = "\"\"\"[\\s\\S]*?\"\"\"|'''[\\s\\S]*?'''|" + STR_C;
  const NUM = "\\b(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|\\d[\\d_]*\\.?\\d*(?:[eE][+-]?\\d+)?)\\b";
  const FN = "\\b[A-Za-z_$][\\w$]*(?=\\()";
  const CLS = "\\b[A-Z][A-Za-z0-9_]*\\b";
  const OP = "=>|[-+*/%=!<>&|^~?:]+";

  // Each language is an ordered list of [cssClass, regexSource]. Earlier rules win.
  const LANGS = {
    js: [["c", "//[^\\n]*|/\\*[\\s\\S]*?\\*/"], ["s", STR_JS], ["k", JS_KW], ["l", LITERALS], ["n", NUM], ["f", FN], ["t", CLS], ["o", OP]],
    ts: [["c", "//[^\\n]*|/\\*[\\s\\S]*?\\*/"], ["s", STR_JS], ["k", TS_KW], ["l", LITERALS], ["n", NUM], ["f", FN], ["t", CLS], ["o", OP]],
    py: [["c", "#[^\\n]*"], ["s", STR_PY], ["k", PY_KW], ["l", LITERALS], ["n", NUM], ["f", FN], ["t", CLS], ["o", OP]],
    c: [["c", "//[^\\n]*|/\\*[\\s\\S]*?\\*/"], ["m", "^[ \\t]*#[ \\t]*\\w+"], ["s", STR_C], ["k", C_KW], ["l", LITERALS], ["n", NUM], ["f", FN], ["t", CLS], ["o", OP]],
    java: [["c", "//[^\\n]*|/\\*[\\s\\S]*?\\*/"], ["m", "@\\w+"], ["s", STR_C], ["k", JAVA_KW], ["l", LITERALS], ["n", NUM], ["f", FN], ["t", CLS], ["o", OP]],
    go: [["c", "//[^\\n]*|/\\*[\\s\\S]*?\\*/"], ["s", STR_JS], ["k", GO_KW], ["l", LITERALS], ["n", NUM], ["f", FN], ["t", CLS], ["o", OP]],
    rust: [["c", "//[^\\n]*|/\\*[\\s\\S]*?\\*/"], ["s", STR_C], ["k", RUST_KW], ["l", LITERALS], ["n", NUM], ["f", "\\b[A-Za-z_][\\w]*!?(?=\\()"], ["t", CLS], ["o", OP]],
    php: [["c", "//[^\\n]*|#[^\\n]*|/\\*[\\s\\S]*?\\*/"], ["m", "<\\?php|\\?>"], ["s", STR_C], ["v", "\\$\\w+"], ["k", PHP_KW], ["l", LITERALS], ["n", NUM], ["f", FN], ["t", CLS], ["o", OP]],
    sh: [["c", "(?:^|\\s)#[^\\n]*"], ["s", STR_C], ["v", "\\$\\{?[A-Za-z_][\\w]*\\}?|\\$\\d"], ["k", SH_KW], ["n", NUM], ["o", "--?[A-Za-z][\\w-]*|[|&;<>]+"]],
    sql: [["c", "--[^\\n]*|/\\*[\\s\\S]*?\\*/"], ["s", "'(?:[^']|'')*'"], ["k", SQL_KW], ["l", LITERALS], ["n", NUM], ["f", FN], ["o", "[-+*/%=<>!]+"]],
    json: [["a", "\"(?:[^\"\\\\\\n]|\\\\.)*\"(?=\\s*:)"], ["s", "\"(?:[^\"\\\\\\n]|\\\\.)*\""], ["l", LITERALS], ["n", "-?\\d+\\.?\\d*(?:[eE][+-]?\\d+)?"]],
    css: [["c", "/\\*[\\s\\S]*?\\*/"], ["s", STR_C], ["m", "@[\\w-]+"], ["n", "#[0-9a-fA-F]{3,8}\\b|-?\\d*\\.?\\d+(?:px|em|rem|%|vh|vw|s|ms|deg|fr)?\\b"], ["a", "[\\w-]+(?=\\s*:(?!:))"], ["t", "[.#][A-Za-z_][\\w-]*"], ["o", "[{}:;>+~]"]],
    html: [["c", "<!--[\\s\\S]*?-->"], ["s", STR_C], ["t", "</?[A-Za-z][\\w:-]*"], ["a", "[A-Za-z_:][\\w:.-]*(?=\\s*=)"], ["o", "/?>|="], ["m", "<![A-Za-z]+[^>]*>"]],
  };
  const ALIAS = {
    javascript: "js", jsx: "js", mjs: "js", node: "js", typescript: "ts", tsx: "ts",
    python: "py", python3: "py", py: "py",
    cpp: "c", "c++": "c", cc: "c", h: "c", hpp: "c", cs: "java", csharp: "java", "c#": "java", kotlin: "java", scala: "java", dart: "java", swift: "java",
    golang: "go", rs: "rust", bash: "sh", shell: "sh", zsh: "sh", console: "sh", terminal: "sh",
    postgres: "sql", postgresql: "sql", mysql: "sql", sqlite: "sql",
    xml: "html", svg: "html", vue: "html", scss: "css", less: "css", jsonc: "json",
  };

  const compiled = {};
  function compile(lang) {
    if (compiled[lang]) return compiled[lang];
    const rules = LANGS[lang];
    const src = rules.map((r) => "(" + r[1] + ")").join("|");
    return (compiled[lang] = { rules, re: new RegExp(src, "gm") });
  }

  // Best-effort guess when the fence has no language label.
  function guess(code) {
    if (/^\s*[{[]/.test(code) && /"\s*:/.test(code)) return "json";
    if (/^\s*<[!A-Za-z]/.test(code)) return "html";
    if (/^\s*(def |import \w+$|from \w+ import|print\()/m.test(code)) return "py";
    if (/^\s*(SELECT|INSERT|UPDATE|DELETE|CREATE)\b/i.test(code)) return "sql";
    if (/^\s*(\$ |#!\/bin\/(ba)?sh|npm |git |sudo )/m.test(code)) return "sh";
    if (/\b(const|let|var|function|=>|console\.log)\b/.test(code)) return "js";
    return null;
  }

  function highlight(code, label) {
    const frag = document.createDocumentFragment();
    let lang = ALIAS[(label || "").toLowerCase()] || (LANGS[(label || "").toLowerCase()] ? (label || "").toLowerCase() : null);
    if (!lang) lang = guess(code);
    if (!lang || code.length > 20000) { frag.append(document.createTextNode(code)); return frag; }
    const { rules, re } = compile(lang);
    re.lastIndex = 0;
    let last = 0, m;
    const plain = (t) => { if (t) frag.append(document.createTextNode(t)); };
    while ((m = re.exec(code))) {
      if (m[0] === "") { re.lastIndex++; continue; }
      let idx = 1; while (idx <= rules.length && m[idx] === undefined) idx++;
      if (idx > rules.length) continue;
      plain(code.slice(last, m.index));
      const span = document.createElement("span");
      span.className = "tok-" + rules[idx - 1][0];
      span.textContent = m[0];
      frag.append(span);
      last = m.index + m[0].length;
    }
    plain(code.slice(last));
    return frag;
  }

  window.CHHighlight = highlight;
})();
