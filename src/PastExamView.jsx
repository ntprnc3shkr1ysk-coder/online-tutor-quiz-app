import React, { useEffect, useMemo, useState } from "react";

const MC = "multiple_choice";
const ORDER = "rearrange";
const kana = ["ア", "イ", "ウ", "エ"];
const choices = q => [q.choice1, q.choice2, q.choice3, q.choice4];
const label = code => code.replace(/^(\d{4})([AB])0(\d)(\d\d)$/, "$1年度 前期$2　$3月$4日");
const sortNumber = (a,b) => a.exam_number.localeCompare(b.exam_number, "ja", {numeric:true});
const join = tokens => tokens.join(" ").replace(/\s+([,.;:!?])/g, "$1");
// Commas are punctuation in the completed sentence, not sortable words.
const arrangementWords = tokens => join(tokens.map(t=>t.replace(/[,;:!?]/g, "").trim()));
const prompt = q => q.question.split("\n").at(-1).replace(/\s+/g," ").replace(/ ([,.;:!?])/g,"$1");
const title = q => label(q.exam_set) + " ・ " + (q.question_type === MC ? "問" : "") + q.exam_number;

function shuffle(items) {
  const list = [...items];
  for (let i=list.length-1; i>0; i--) {
    const j = Math.floor(Math.random()*(i+1));
    [list[i],list[j]] = [list[j],list[i]];
  }
  return list;
}

// Each question uses six chunks; multiword chunks must stay together.
function fits(tokens, answer) {
  if (!tokens.length) return !answer;
  return tokens.some((t,i) => (answer === t || answer.startsWith(t+" ")) &&
    fits(tokens.filter((_,j) => j !== i), answer.slice(t.length).trim()));
}

async function readPages(makeQuery) {
  const rows = [];
  for (let from=0;;from+=500) {
    const {data,error} = await makeQuery().range(from, from+499);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 500) return rows;
  }
}

function QuestionEditor({questions, type, scope, onSave, onClose}) {
  const [draft,setDraft] = useState(null);
  const [error,setError] = useState("");
  const [saving,setSaving] = useState(false);
  const isMC = draft?.question_type === MC;
  function begin(q) {
    setError("");
    const d = q || {exam_set:scope==="all"?"":scope, exam_number:"", question_type:type,
      question:"", answer:"", tokens:[], explanation:{}};
    setDraft({...d, question:d.question.split("\n").at(-1), japanese:d.question.split("\n").slice(0,-1).join(""),
      words:d.tokens.join("\n"), reason:d.explanation.reason||"", grammar:d.explanation.grammar||"",
      chunks:d.explanation.chunks||"", options:d.explanation.options||["","","",""]});
  }
  function input(key, text, rows=1, hint="") {
    const props={required:true, value:draft[key]||"", placeholder:hint,
      onChange:e=>setDraft({...draft,[key]:e.target.value})};
    return <label>{text}{rows>1?<textarea {...props} rows={rows}/>:<input {...props}/>}</label>;
  }
  async function save(e) {
    e.preventDefault();
    if (saving) return;
    setError("");
    try {
      const exam_set=draft.exam_set.trim(), exam_number=draft.exam_number.trim();
      const english=draft.question.trim().replace(/\s+/g," ");
      const answer=draft.answer.trim().replace(/\s+/g," ");
      const tokens=isMC?[]:draft.words.split("\n").map(t=>t.trim().replace(/\s+/g," ")).filter(Boolean);
      const opts=choices(draft).map(c=>(c||"").trim().replace(/\s+/g," "));
      const explanation={...draft.explanation,reason:draft.reason.trim(),grammar:draft.grammar.trim()};
      if (!exam_set || !exam_number || !answer || !explanation.reason || !explanation.grammar ||
          english.split("____").length!==2)
        throw Error("必須項目を入力し、英文の空所を ____ で1か所だけ示してください。");
      if (questions.some(q=>q.id!==draft.id && q.exam_set===exam_set && q.exam_number===exam_number && q.question_type===draft.question_type))
        throw Error("その試験日と問題番号はすでに登録されています。");
      if (isMC) {
        explanation.options=draft.options.map(o=>o.trim());
        if (!opts.every(Boolean)||new Set(opts).size!==4||!opts.includes(answer)||!explanation.options.every(Boolean))
          throw Error("異なる4つの選択肢、正解、各選択肢の解説を確認してください。");
      } else {
        explanation.chunks=draft.chunks.trim();
        if (!draft.japanese.trim()||!explanation.chunks||tokens.length!==6||!fits(tokens,answer))
          throw Error("日本語とまとまりを入力し、正解が語群の6つを1回ずつ使う並びか確認してください。");
      }
      const row={id:draft.id||"KNEW-"+crypto.randomUUID(),question_type:draft.question_type, exam_set, exam_number,
        question:isMC?english:draft.japanese.trim().replace(/\n/g,"")+"\n"+english,
        answer,tokens,explanation,unit:draft.unit||"近畿大 "+exam_set+(isMC?"｜文法":"｜並べ替え")};
      opts.forEach((c,i)=>{row["choice"+(i+1)]=isMC?c:null;});
      setSaving(true);
      await onSave(row,!!draft.id);
      setDraft(null);
    } catch(err) { setError(err.message); } finally { setSaving(false); }
  }
  return <section>
    <div className="kRow"><h2>問題管理 ・ {type===MC?"4択":"並べ替え"}</h2>
      <button disabled={saving} onClick={onClose}>閉じる</button></div>
    {!draft ? <>
      <label>編集する問題<select defaultValue="" onChange={e=>begin(questions.find(q=>q.id===e.target.value))}>
        <option value="" disabled>問題を選択</option>
        {questions.filter(q=>q.question_type===type && (scope==="all"||q.exam_set===scope))
          .sort((a,b)=>b.exam_set.localeCompare(a.exam_set)||sortNumber(a,b)).map(q=>
          <option key={q.id} value={q.id}>{title(q)}　{q.question.slice(0,22)}…</option>)}
      </select></label>
      <button onClick={()=>begin(null)}>＋ 新規登録</button>
    </> : <form onSubmit={save}>
      <fieldset disabled={saving}>
        {input("exam_set","試験コード",1,"例：2025B0213")}
        {input("exam_number","問題番号",1,isMC?"例：13":"例：Ⅵ-A")}
        {!isMC && input("japanese","日本語",2)}
        {input("question","英文（空所は ____ ）",3)}
        {isMC?kana.map((k,i)=><div key={k}>
          {input("choice"+(i+1),"選択肢 "+k)}
          <label>{k} の解説<textarea rows={2} value={draft.options[i]||""} required
            onChange={e=>setDraft({...draft,options:draft.options.map((o,j)=>i===j?e.target.value:o)})}/></label>
        </div>):input("words","語群（1行に1つ、全6行）",6)}
        {isMC?<label>正解<select required value={draft.answer} onChange={e=>setDraft({...draft,answer:e.target.value})}>
          <option value="">選択してください</option>
          {choices(draft).map((c,i)=><option key={i} value={c||""}>{kana[i]}　{c}</option>)}
        </select></label>:input("answer","正しい並び（空所に入る部分）",2)}
        {!isMC && input("chunks","意識するまとまり",2)}
        {input("reason","考え方",3)}
        {input("grammar","文法のポイント",3)}
        {error && <p role="alert">{error}</p>}
        <div className="kActions">
          <button className="kPrimary" type="submit">{saving?"保存中…":"保存"}</button>
          <button type="button" onClick={()=>setDraft(null)}>キャンセル</button>
        </div>
      </fieldset>
    </form>}
  </section>;
}

const topics=["接続詞・前置詞","文型・使役・知覚","主語と動詞の一致","倒置・強調・省略","動名詞・不定詞","比較","数量・代名詞・冠詞","語法・熟語","関係詞","時制","受動態・分詞","仮定法・提案・助動詞","名詞節・間接疑問"];
const topicMap={
  "2025B0213":[0,1,2,3,4,5,6,6,7,8,8,12],
  "2024B0211":[9,9,10,5,8,11,2,10,11,8,11,0],
  "2024B0213":[8,12,4,8,0,11,6,6,10,3,7,5],
  "2023A0129":[11,4,6,7,8,10,4,11,8,7,4,5],
  "2025B0211":[4,0,5,0,8,11,5,8,1,1,7,6],
  "2024A0128":[3,0,3,3,5,2,11,11,4,4,12,1],
  "2023B0213":[4,8,11,3,1,11,1,8,1,3,12,8],
  "2025A0126":[12,1,8,9,3,6,8,8,10,7,4,12],
  "2025A0125":[9,10,9,4,9,0,8,4,0,3,4,1],
  "2023B0211":[7,2,6,10,11,11,0,8,4,4,1,12]
};
function topicOf(q){
  const i=q.question_type===MC?Number(q.exam_number)-13:8+"ABCD".indexOf(q.exam_number.slice(-1));
  return topics[topicMap[q.exam_set]?.[i]]||"その他";
}
const limits={[MC]:5*60000/8,[ORDER]:5*60000/4};
const names={correct:"正解",wrong:"誤答",unknown:"わからない",timeout:"時間切れ",unseen:"未回答"};
function Verdict({status,children}) {
  return <span className="kVerdict" data-result={status}>{children ?? names[status]}</span>;
}
const statusOf=r=>!r?"unseen":r.exam_outcome||(r.is_correct?"correct":"wrong");
const elapsed=r=>r?.exam_elapsed_ms==null?"":(r.exam_elapsed_ms/1000).toFixed(1)+"秒";
function stamp(raw){
  if(!raw)return "日時不明";
  const date=new Date(/Z|[+-]\d\d:\d\d$/.test(raw)?raw:raw+"Z");
  return date.toLocaleString("ja-JP",{timeZone:"Asia/Tokyo"});
}
function Report({questions,records,close,reload,isTeacher}) {
  const [type,setType]=useState("");
  const [tag,setTag]=useState("");
  const [state,setState]=useState("");
  const [exam,setExam]=useState("");
  const [attempt,setAttempt]=useState("first");
  const list=questions.filter(q=>(!type||q.question_type===type)&&(!exam||q.exam_set===exam))
    .map(q=>{
      const logs=records.get(q.id)||[];
      return {q,logs,first:statusOf(logs.at(-1)),latest:statusOf(logs[0]),topic:topicOf(q)};
    }).sort((a,b)=>b.q.exam_set.localeCompare(a.q.exam_set)||sortNumber(a.q,b.q));
  const groups=[...new Set(list.map(x=>x.topic))].map(t=>{
    const entries=list.filter(x=>x.topic===t && x.first!=="unseen");
    const n=k=>entries.filter(x=>x.first===k).length;
    return {t,total:entries.length,ok:n("correct"),wrong:n("wrong"),unknown:n("unknown"),timeout:n("timeout")};
  }).sort((a,b)=>(b.total-b.ok)-(a.total-a.ok)||b.total-a.total);
  const visible=list.filter(x=>(!tag||x.topic===tag)&&(!state||x[attempt]===state));
  const n=k=>list.filter(x=>x.first===k).length;
  return <section>
    <div className="kRow"><h2>解答履歴・分野別分析</h2><button onClick={close}>戻る</button></div>
    <div className="kRow"><p className="kHint">解き直しても初回の結果は残ります。</p><button onClick={reload}>最新に更新</button></div>
    <label>形式<select value={type} onChange={e=>{setType(e.target.value);setTag("")}}>
      <option value="">両方</option><option value={MC}>4択</option><option value={ORDER}>並べ替え</option>
    </select></label>
    <label>試験日<select value={exam} onChange={e=>{setExam(e.target.value);setTag("")}}>
      <option value="">全日程</option>{[...new Set(questions.map(q=>q.exam_set))].sort().reverse().map(c=><option key={c} value={c}>{label(c)}</option>)}
    </select></label>
    <h2>初回の結果 ・ 解答済み {list.length-n("unseen")}問</h2>
    <div className="kTotals">{Object.entries(names).map(([k,name])=><span key={k}>{name} <b>{n(k)}</b></span>)}</div>
    <details open={isTeacher}><summary>分野別の初回結果</summary>
      <p className="kHint">正解できなかった件数の多い順。未回答は集計外です。</p>
      {groups.filter(g=>g.total).map(g=><div className="kStat" key={g.t}>
        <b>{g.t}</b>　{g.total}問中 {g.ok}問正解<br/>
        誤答 {g.wrong}　わからない {g.unknown}　時間切れ {g.timeout}
      </div>)}
    </details>
    <h3>問題ごとの履歴</h3>
    <select aria-label="分野" value={tag} onChange={e=>setTag(e.target.value)}>
      <option value="">全分野</option>{groups.map(g=><option key={g.t}>{g.t}</option>)}
    </select>
    <div className="kTabs">
      <select aria-label="対象の解答" value={attempt} onChange={e=>setAttempt(e.target.value)}><option value="first">初回</option><option value="latest">直近</option></select>
      <select aria-label="判定" value={state} onChange={e=>setState(e.target.value)}>
        <option value="">すべて</option>{Object.entries(names).map(([k,v])=><option key={k} value={k}>{v}</option>)}
      </select>
    </div>
    <b>該当 {visible.length}問</b>
    {visible.map(({q,logs,first,latest,topic})=><details key={q.id} className="kStat">
      <summary>{title(q)} ・ {logs.length}回<br/>
        <span>初回：<Verdict status={first}/>　直近：<Verdict status={latest}/></span></summary>
      {(isTeacher||logs.length>0) && <>
        <b>{topic}</b><p style={{whiteSpace:"pre-wrap"}}>{q.question}</p>
        <p>{q.question_type===MC?choices(q).map((c,i)=>kana[i]+" "+c).join("　"):q.tokens.map(t=>arrangementWords([t])).join(" / ")}</p>
      </>}
      {logs.map((r,i)=><div className="kStat" key={r.id||i}>
        <b>{logs.length-i}回目 ・ <Verdict status={statusOf(r)}/>　{elapsed(r)}</b><br/>{stamp(r.answered_at)}
        <br/>解答：{r.selected_choice||"―"}<br/>正解：{r.correct_answer||q.answer}
      </div>)}
    </details>)}
  </section>;
}

function Timer({deadline,expire}) {
  const [left,setLeft]=useState(()=>Math.max(0,deadline-Date.now()));
  const callback=React.useRef(expire);
  callback.current=expire;
  useEffect(()=>{
    function tick(){
      const ms=Math.max(0,deadline-Date.now());
      setLeft(ms);
      if(!ms) callback.current();
    }
    const interval=setInterval(tick,100);
    document.addEventListener("visibilitychange",tick);
    tick();
    return ()=>{clearInterval(interval);document.removeEventListener("visibilitychange",tick)};
  },[deadline]);
  return <div className="kTimer" role="timer" style={{color:left<=5000?"#a52d1d":"#1b55ae"}}>
    残り {(Math.ceil(left/100)/10).toFixed(1)} 秒
  </div>;
}

const polarisLinks = {
  "K23A0129-M13": {"ids":["PO054"],"partial":false,"topic":"With＋名詞で過去の仮定"},
  "K23A0129-M15": {"ids":["PO292"],"partial":true,"topic":"noneと複数動詞／人数の区別"},
  "K23A0129-M17": {"ids":["PO164改"],"partial":false,"topic":"visitの目的語となるwhich"},
  "K23A0129-M18": {"ids":["PO147"],"partial":false,"topic":"Having＋過去分詞"},
  "K23A0129-M19": {"ids":["PO111","PO336改"],"partial":true,"topic":"finish＋動名詞／別動詞"},
  "K23A0129-R01": {"ids":["PO160改"],"partial":true,"topic":"目的格の省略／be to one's taste"},
  "K23A0129-R02": {"ids":["PO309改"],"partial":true,"topic":"everyの単数扱い／other than"},
  "K23A0129-R04": {"ids":["PO192改"],"partial":false,"topic":"倍数＋the＋数量名詞＋of"},
  "K23B0211-M14": {"ids":["PO077改"],"partial":false,"topic":"現在完了の受動態"},
  "K23B0211-M15": {"ids":["PO292"],"partial":true,"topic":"2人のneitherとnoneの区別"},
  "K23B0211-M16": {"ids":["PO142"],"partial":false,"topic":"文頭の過去分詞の受動の意味"},
  "K23B0211-M17": {"ids":["PO108"],"partial":false,"topic":"過去の習慣used to（本問では動詞省略）"},
  "K23B0211-M19": {"ids":["PO262"],"partial":false,"topic":"譲歩の前置詞＋名詞と接続詞の区別"},
  "K23B0211-M20": {"ids":["PO167"],"partial":false,"topic":"whatが節内で主語"},
  "K23B0211-R01": {"ids":["PO134","PO122"],"partial":true,"topic":"with O on／difficulty in doing"},
  "K23B0211-R02": {"ids":["PO124"],"partial":false,"topic":"There is no doing"},
  "K23B0211-R03": {"ids":["PO360改"],"partial":false,"topic":"find it＋形容詞＋to do"},
  "K23B0211-R04": {"ids":["PO206"],"partial":true,"topic":"間接疑問と受動態"},
  "K23B0213-M13": {"ids":["PO115","PO147"],"partial":true,"topic":"前置詞後の完了受動の動名詞"},
  "K23B0213-M14": {"ids":["PO157"],"partial":false,"topic":"whereの後ろに完全文"},
  "K23B0213-M15": {"ids":["PO042"],"partial":true,"topic":"otherwiseで仮定を表す"},
  "K23B0213-M16": {"ids":["PO233改"],"partial":false,"topic":"Little＋倒置"},
  "K23B0213-M17": {"ids":["PO363改"],"partial":false,"topic":"keep O＋形容詞"},
  "K23B0213-M19": {"ids":["PO351","PO365"],"partial":true,"topic":"want O＋過去分詞"},
  "K23B0213-R01": {"ids":["PO360改","PO132"],"partial":true,"topic":"find it＋形容詞＋that節"},
  "K23B0213-R02": {"ids":["PO233改","PO244"],"partial":true,"topic":"Not untilの前置と倒置"},
  "K23B0213-R03": {"ids":["PO206"],"partial":true,"topic":"as to＋間接疑問"},
  "K23B0213-R04": {"ids":["PO167"],"partial":false,"topic":"What節全体が主語"},
  "K24A0128-M13": {"ids":["PO239","PO206"],"partial":true,"topic":"強調構文を間接疑問にする"},
  "K24A0128-M15": {"ids":["PO236"],"partial":false,"topic":"so＋助動詞＋主語"},
  "K24A0128-M16": {"ids":["PO233改"],"partial":false,"topic":"否定語前置による倒置"},
  "K24A0128-M18": {"ids":["PO306","PO075改"],"partial":true,"topic":"割合の一致と受動態"},
  "K24A0128-M19": {"ids":["PO024"],"partial":true,"topic":"must have＋過去分詞"},
  "K24A0128-R01": {"ids":["PO317改"],"partial":false,"topic":"副詞＋enough＋to do"},
  "K24A0128-R02": {"ids":["PO115","PO130"],"partial":true,"topic":"Besides beingと過去分詞の後置修飾"},
  "K24A0128-R03": {"ids":["PO079"],"partial":true,"topic":"How come＋平叙語順／decide to"},
  "K24A0128-R04": {"ids":["PO356"],"partial":true,"topic":"発見を表すfindの受動態＋doing"},
  "K24B0211-M13": {"ids":["PO005"],"partial":false,"topic":"時・条件の副詞節で未来に現在形"},
  "K24B0211-M15": {"ids":["PO077改"],"partial":true,"topic":"過去進行受動と完了受動の区別"},
  "K24B0211-M17": {"ids":["PO159"],"partial":false,"topic":"所有格whose＋名詞"},
  "K24B0211-M18": {"ids":["PO061改"],"partial":false,"topic":"It is time S＋過去形"},
  "K24B0211-M19": {"ids":["PO276改","PO221"],"partial":true,"topic":"evidenceの不可算性とany"},
  "K24B0211-M20": {"ids":["PO331"],"partial":false,"topic":"There was＋名詞＋現在分詞"},
  "K24B0211-R02": {"ids":["PO160改"],"partial":false,"topic":"目的格の省略と前置詞の後置"},
  "K24B0211-R03": {"ids":["PO035"],"partial":false,"topic":"had better not＋原形"},
  "K24B0211-R04": {"ids":["PO262","PO115"],"partial":true,"topic":"despite＋動名詞"},
  "K24B0213-M13": {"ids":["PO159"],"partial":false,"topic":"所有格whose＋名詞"},
  "K24B0213-M14": {"ids":["PO206"],"partial":true,"topic":"discuss howの選択と間接疑問の語順"},
  "K24B0213-M17": {"ids":["PO262"],"partial":true,"topic":"For all＋名詞の譲歩"},
  "K24B0213-R01": {"ids":["PO115"],"partial":true,"topic":"good at doingの後置修飾"},
  "K24B0213-R02": {"ids":["PO239","PO108"],"partial":true,"topic":"強調構文とused to／next door to where"},
  "K24B0213-R04": {"ids":["PO291"],"partial":false,"topic":"比較対象をthose ofで置き換える"},
  "K25A125-M13": {"ids":["PO017"],"partial":true,"topic":"since＋起点と期間の区別"},
  "K25A125-M14": {"ids":["PO075改"],"partial":false,"topic":"beの後に受動の過去分詞"},
  "K25A125-M16": {"ids":["PO367改","PO369"],"partial":false,"topic":"動詞＋人＋to do"},
  "K25A125-M17": {"ids":["PO009"],"partial":false,"topic":"時・条件の副詞節で完了を表す現在完了"},
  "K25A125-M20": {"ids":["PO091改"],"partial":true,"topic":"結果の不定詞never to be heard from"},
  "K25A125-R02": {"ids":["PO233改","PO244"],"partial":true,"topic":"Not untilの前置と倒置／occur to"},
  "K25A125-R03": {"ids":["PO103"],"partial":true,"topic":"人の評価ofと完了不定詞"},
  "K25A125-R04": {"ids":["PO313改"],"partial":false,"topic":"too＋形容詞＋a＋名詞"},
  "K25A126-M14": {"ids":["PO358改"],"partial":true,"topic":"makeの受動態ではtoが必要"},
  "K25A126-M15": {"ids":["PO173"],"partial":true,"topic":"however much＋動詞"},
  "K25A126-M17": {"ids":["PO237改","PO238改"],"partial":false,"topic":"否定への同意neither＋倒置"},
  "K25A126-M18": {"ids":["PO293"],"partial":true,"topic":"Almost allとMost"},
  "K25A126-M19": {"ids":["PO159"],"partial":true,"topic":"名詞＋of whichによる所有"},
  "K25A126-R01": {"ids":["PO142"],"partial":false,"topic":"過去分詞で始める受動の分詞構文"},
  "K25A126-R02": {"ids":["PO130"],"partial":true,"topic":"work one's way out of／caused by"},
  "K25A126-R03": {"ids":["PO115"],"partial":true,"topic":"with a view to doing"},
  "K25A126-R04": {"ids":["PO163改"],"partial":true,"topic":"離れた先行詞とwhen"},
  "K25B0211-M13": {"ids":["PO336改"],"partial":true,"topic":"enjoy＋受動の動名詞"},
  "K25B0211-M14": {"ids":["PO263"],"partial":false,"topic":"unlessで条件を表す"},
  "K25B0211-M15": {"ids":["PO179"],"partial":false,"topic":"not as＋原級＋as"},
  "K25B0211-M18": {"ids":["PO054","PO042"],"partial":false,"topic":"With＋名詞と仮定法過去完了"},
  "K25B0211-M20": {"ids":["PO173"],"partial":false,"topic":"however＝no matter how＋副詞"},
  "K25B0211-R01": {"ids":["PO356","PO362"],"partial":true,"topic":"find oneself doing"},
  "K25B0211-R02": {"ids":["PO355"],"partial":false,"topic":"hear＋人＋原形"},
  "K25B0213-M13": {"ids":["PO262","PO259"],"partial":true,"topic":"逆接の等位接続詞yet"},
  "K25B0213-M14": {"ids":["PO365","PO351"],"partial":false,"topic":"getまたはhave＋物＋過去分詞"},
  "K25B0213-M15": {"ids":["PO306","PO137改"],"partial":true,"topic":"主語の中心と分詞修飾／was"},
  "K25B0213-M16": {"ids":["PO236"],"partial":false,"topic":"so＋助動詞＋主語"},
  "K25B0213-M17": {"ids":["PO118改"],"partial":false,"topic":"動名詞の意味上の主語"},
  "K25B0213-M18": {"ids":["PO083","PO084"],"partial":true,"topic":"be to do の基本形と受動態（be to be＋過去分詞）"},
  "K25B0213-M19": {"ids":["PO305"],"partial":false,"topic":"quite a few＋複数名詞"},
  "K25B0213-R01": {"ids":["PO096"],"partial":false,"topic":"so kind as to do"},
  "K25B0213-R02": {"ids":["PO349改"],"partial":false,"topic":"spare／save＋人＋the trouble of doing"},
  "K25B0213-R03": {"ids":["PO239","PO167"],"partial":true,"topic":"whateverと強調構文"},
  "K25B0213-R04": {"ids":["PO266"],"partial":false,"topic":"whether S V or notの名詞節"},
};

function PolarisPractice({link,supabase,isTeacher}) {
  const dialog=React.useRef(null);
  const [items,setItems]=useState([]);
  const [index,setIndex]=useState(0);
  const [answers,setAnswers]=useState({});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const item=items[index];
  const selected=answers[item?.id];
  async function open(){
    dialog.current.showModal();
    if(items.length||busy)return;
    setBusy(true);setError("");
    try {
      const {data,error}=await supabase.from("questions")
        .select("id,question,choice1,choice2,choice3,choice4,answer,unit")
        .is("exam_set",null).in("id",link.ids);
      if(error)throw error;
      const list=link.ids.map(id=>data.find(q=>q.id===id))
        .filter(q=>q && q.answer && choices(q).includes(q.answer))
        .map(q=>({...q,options:shuffle(choices(q))}));
      if(!list.length)throw Error();
      setItems(list);
    } catch {
      setError("類題を読み込めませんでした。閉じてもう一度お試しください。");
    } finally {setBusy(false);}
  }
  async function answer(choice){
    if(busy||selected)return;
    setAnswers(prev=>({...prev,[item.id]:choice}));
    if(isTeacher)return;
    setBusy(true);
    try {
      const {error}=await supabase.from("answer_logs").insert({
        question_id:item.id,selected_choice:choice,correct_answer:item.answer,
        is_correct:choice===item.answer,unit:item.unit||"未分類"
      });
      if(error)throw error;
    } catch {
      setError("ポラリスの履歴に保存できませんでした。");
    } finally {setBusy(false);}
  }
  return <div className="kRelated">
    <b>{link.partial?"関連する基礎練習":"同じ解き方の練習"}</b>
    <div>{link.topic}</div>
    <button className="kFull" onClick={open}>ポラリスの類題を解いてみる</button>
    <dialog ref={dialog} aria-label="ポラリスの類題" className="kPolaris">
      <div className="kRow"><b>ポラリスの類題</b>
        <button onClick={()=>dialog.current.close()}>過去問に戻る</button>
      </div>
      {busy && <p role="status">{item?"保存中…":"読み込み中…"}</p>}
      {error && <p role="alert">{error}</p>}
      {item && <>
        <p className="kHint">{item.id} ・ {index+1} / {items.length}</p>
        <p className="kEn" lang="en">{item.question}</p>
        <div className="kChoices">{item.options.map((c,i)=>
          <button key={i} disabled={!!selected||busy} onClick={()=>answer(c)}
            className={!selected?"":c===item.answer?"kCorrect":c===selected?"kWrong":""}>
            <span>{kana[i]}</span>{c}{selected && (c===item.answer?" ○":c===selected?" ×":"")}
          </button>)}</div>
        {selected && <>
          <p role="status"><Verdict status={selected===item.answer?"correct":"wrong"}/>　正解：{item.answer}</p>
          {index+1<items.length && <button className="kFull" disabled={busy}
            onClick={()=>{setError("");setIndex(index+1);dialog.current.scrollTop=0;}}>次の類題</button>}
          <button className="kPrimary kFull" onClick={()=>dialog.current.close()}>元の解説に戻る</button>
        </>}
      </>}
    </dialog>
  </div>;
}

function WordBuilder({q,order,picked,setPicked,onSubmit}) {
  const [groups,setGroups]=useState([]);
  const [draft,setDraft]=useState(null);
  const words=ids=>arrangementWords(ids.map(i=>q.tokens[i]));
  // Keep token identities even when the same word occurs twice.
  const blocks=order.flatMap(({i})=>{
    const group=groups.find(g=>g.includes(i));
    return !group ? [[i]] : group[0]===i ? [group] : [];
  });
  const placed=picked.map(i=>blocks.find(b=>b[0]===i)).filter(Boolean);
  const free=blocks.filter(b=>!picked.includes(b[0]));
  const pending=draft?.flat() || [];
  function save(){
    setGroups([...groups.filter(g=>!pending.includes(g[0])),pending]);
    setDraft(null);
  }
  function move(index,delta){
    const next=placed.slice();
    const [block]=next.splice(index,1);
    next.splice(index+delta,0,block);
    setPicked(next.flat());
  }
  return <>
    <div className="kRow">
      <h3>{draft?"塊の下書き":"語句を順に選択"}</h3>
      {!draft && <button disabled={free.length<2} onClick={()=>setDraft([])}>塊を作る</button>}
    </div>
    {draft ? <div className="kDraft">
      まとめたい語句を順にタップ（2つ以上）
      <strong lang="en">{words(pending)||"____"}</strong>
      <div className="kActions">
        <button onClick={()=>setDraft(null)}>キャンセル</button>
        <button disabled={!draft.length} onClick={()=>setDraft(draft.slice(0,-1))}>1つ戻す</button>
        <button className="kPrimary" disabled={draft.length<2} onClick={save}>塊にする</button>
      </div>
    </div> : placed.length>0 && <div className="kWords">
      {placed.map((b,i)=><span className="kUnit" key={b[0]}>
        <button aria-label={words(b)+"を左へ"} disabled={!i} onClick={()=>move(i,-1)}>←</button>
        <button aria-label={words(b)+"を選択肢に戻す"} onClick={()=>setPicked(picked.filter(x=>!b.includes(x)))}>{words(b)} ×</button>
        <button aria-label={words(b)+"を右へ"} disabled={i===placed.length-1} onClick={()=>move(i,1)}>→</button>
      </span>)}
    </div>}
    <div className="kWords">{blocks.map(b=>
      <span className="kUnit" key={b[0]}>
        <button className={b.length>1?"kLinked":""} disabled={picked.includes(b[0])||pending.includes(b[0])}
          onClick={()=>draft?setDraft([...draft,b]):setPicked([...picked,...b])}>{words(b)}</button>
        {b.length>1 && !draft && <button aria-label={words(b)+"を分ける"} onClick={()=>setGroups(groups.filter(g=>g!==b))}>分ける</button>}
      </span>)}</div>
    {!draft && <div className="kActions">
      <button disabled={!picked.length} onClick={()=>setPicked(placed.slice(0,-1).flat())}>1つ戻す</button>
      <button onClick={()=>setPicked([])} disabled={!picked.length}>やり直す</button>
      <button className="kPrimary" disabled={picked.length!==order.length} onClick={onSubmit}>答え合わせ</button>
    </div>}
  </>;
}

export default function PastExamView({supabase, onBack, isTeacher}) {
  const [questions,setQuestions]=useState([]);
  const [records,setRecords]=useState(new Map());
  const [report,setReport]=useState(false);
  const [firstPass,setFirstPass]=useState(false);
  const [deadline,setDeadline]=useState(0);
  const locked=React.useRef(false);
  const [type,setType]=useState(MC);
  const [scope,setScope]=useState("all");
  const [queue,setQueue]=useState([]);
  const [random,setRandom]=useState(false);
  const [completed,setCompleted]=useState(0);
  const [index,setIndex]=useState(0);
  const [picked,setPicked]=useState([]);
  const [order,setOrder]=useState([]);
  const [result,setResult]=useState(null);
  const [summary,setSummary]=useState(null);
  const [count,setCount]=useState(0);
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(true);
  const [editing,setEditing]=useState(false);
  const [saving,setSaving]=useState(false);
  const [notice,setNotice]=useState("");
  const [retry,setRetry]=useState(0);
  const [review,setReview]=useState(false);
  const [retryMode,setRetryMode]=useState(false);
  const [logError,setLogError]=useState("");
  useEffect(()=>{
    let current=true;
    setLoading(true); setError(""); setLogError("");
    const data=readPages(()=>supabase.from("questions").select("*")
      .not("exam_set","is",null).order("id"));
    const history=readPages(()=>supabase.from("answer_logs").select("id,question_id,is_correct,selected_choice,correct_answer,exam_outcome,exam_elapsed_ms,answered_at")
      .not("exam_set","is",null).order("answered_at",{ascending:false}).order("id"));
    Promise.allSettled([data,history]).then(([rows,logs])=>{
      if (!current) return;
      if (rows.status==="fulfilled") setQuestions(rows.value);
      else setError("問題を読み込めませんでした。");
      if (logs.status==="fulfilled") {
        const map=new Map();
        for(const row of logs.value){
          if(!map.has(row.question_id)) map.set(row.question_id,[]);
          map.get(row.question_id).push(row);
        }
        setRecords(map);
      } else setLogError("履歴を読み込めませんでした。再読み込みしてください。");
      setLoading(false);
    });
    return ()=>{current=false;};
  },[supabase,retry]);
  const byType=useMemo(()=>questions.filter(item=>item.question_type===type),[questions,type]);
  const sets=[...new Set(byType.map(item=>item.exam_set))].sort().reverse();
  const wrong=byType.filter(item=>records.get(item.id)?.[0]?.is_correct===false);
  const items=scope==="all"?byType:byType.filter(item=>item.exam_set===scope).sort(sortNumber);
  const unseen=questions.filter(item=>!records.has(item.id))
    .sort((a,b)=>b.exam_set.localeCompare(a.exam_set)||sortNumber(a,b));
  const q=queue[index];
  const moveTop=()=>window.scrollTo(0,0);
  function resetQuestion(item) {
    locked.current=false;
    setDeadline(Date.now()+limits[item.question_type]);
    setPicked([]); setResult(null); setError(""); setNotice("");
    setOrder(item?.question_type===ORDER ? shuffle(item.tokens.map((t,i)=>({t,i}))) : []);
    moveTop();
  }
  function start(list, randomMode=false, mistakesOnly=false, initial=false) {
    if (!list.length) return;
    setFirstPass(initial); setRetryMode(mistakesOnly);
    setRandom(randomMode); setCompleted(0);
    setQueue(list); setIndex(0); setCount(0); setSummary(null); resetQuestion(list[0]);
  }
  function changeType(t) {
    setType(t); setReview(false); setEditing(false); setNotice("");
    if (scope!=="all"&&!questions.some(x=>x.exam_set===scope&&x.question_type===t)) setScope("all");
  }
  async function saveLog(row) {
    setSaving(true); setError("");
    try {
      const {error:e}=await supabase.from("answer_logs").insert(row);
      if(e && e.code!=="23505") throw e;
      row={...row,answered_at:row.answered_at||new Date().toISOString()};
      setRecords(prev=>new Map(prev).set(row.question_id,[row,...(prev.get(row.question_id)||[])]));
    } catch {
      setError("解答を保存できませんでした。通信状況をご確認ください。");
    } finally {setSaving(false);}
  }
  function submit(choice,kind) {
    if (result||saving||!q||locked.current) return;
    locked.current=true;
    const now=Date.now(), limit=limits[q.question_type];
    const timeout=now>=deadline||kind==="timeout";
    const selected=q.question_type===ORDER ? join(picked.map(i=>q.tokens[i])) : (timeout?"":choice);
    const correct=!timeout&&!kind&&selected===q.answer;
    const outcome=timeout?"timeout":kind|| (correct?"correct":"wrong");
    const row={id:crypto.randomUUID(),question_id:q.id,selected_choice:selected,correct_answer:q.answer,
      is_correct:correct,unit:q.unit,exam_set:q.exam_set,exam_outcome:outcome,
      exam_elapsed_ms:timeout?limit:Math.max(0,limit+now-deadline)};
    setResult({selected,correct,row});
    if (correct) setCount(n=>n+1);
    if (!isTeacher) saveLog(row);
  }
  function finish() {
    const answered=completed+index+Number(!!result);
    setQueue([]); setResult(null); setError("");
    if(answered) setSummary({correct:count,answered,total:random||retryMode?null:queue.length});
    moveTop();
  }
  function next() {
    if (index+1>=queue.length) {
      if (!random) return finish();
      const batch=shuffle(queue);
      if (batch.length>1 && batch[0].id===q.id) {
        const j=1+Math.floor(Math.random()*(batch.length-1));
        [batch[0],batch[j]]=[batch[j],batch[0]];
      }
      setCompleted(n=>n+queue.length);
      setQueue(batch); setIndex(0); resetQuestion(batch[0]);
      return;
    }
    setIndex(index+1); resetQuestion(queue[index+1]);
  }
  async function saveQuestion(row,existing) {
    const req=existing?
      supabase.from("questions").update(row).eq("id",row.id).not("exam_set","is",null):
      supabase.from("questions").insert(row);
    const {data,error:e}=await req.select().single();
    if (e) throw Error("保存できませんでした。入力欄と通信状況をご確認ください。");
    setQuestions(prev=>[...prev.filter(item=>item.id!==data.id),data]);
    setNotice(title(data)+" を保存しました。"); setScope(data.exam_set);
    setEditing(false); moveTop();
  }
  const en=q?prompt(q):"";
  const [left,right]=en.split("____");
  const caption=isTeacher?"先生用・試し解き":"生徒用";
  const correctNav=React.useRef(null);
  useEffect(()=>{
    if (result?.correct) correctNav.current?.scrollIntoView({block:"nearest"});
  },[result]);
  const navigation=result && <>
      {saving && <small>解答を保存中…</small>}
      {error && <div role="alert">{error}<button onClick={()=>saveLog(result.row)}>再保存</button></div>}
      <button className="kPrimary kFull" disabled={saving||!!error} onClick={next}>
        {!random && index+1===queue.length?"結果を見る":"次の問題"}
      </button>
  </>;
  return <div className="kindai">
    <style>{styles}</style>
    <main>
      <div className="kRow">
        <button className="kBack" onClick={onBack} disabled={saving||!!(result&&error)}>‹ 通常の練習に戻る</button>
        <span className="kTag">{caption}</span>
      </div>
      <h1>近畿大学 <span>過去問モード</span></h1>
      {isTeacher && <p className="kHint">試し解きの結果は生徒の履歴や間違えリストに残りません。</p>}
      {loading && <section role="status">読み込み中…</section>}
      {!q && (error||logError) && <section>
        <p role="alert">{error||logError}</p>
        <button onClick={()=>setRetry(n=>n+1)}>再読み込み</button>
      </section>}
      {notice && <p role="status">{notice}</p>}
      {!loading && !error && !logError && report && <Report questions={questions} records={records}
        isTeacher={isTeacher} close={()=>{setReport(false);moveTop();}} reload={()=>setRetry(n=>n+1)}/>}
      {!loading && !error && !logError && !report && !q && !summary && <>
        <section>
          <div className="kRow"><h2>初回チャレンジ</h2><b>未回答 {unseen.length}問</b></div>
          <p>4択は1問37.5秒、並べ替えは1文75秒。時間切れと「わからない」も記録します。</p>
          {!isTeacher && <button className="kPrimary kFull" disabled={!unseen.length}
            onClick={()=>{setReview(false);setEditing(false);start(unseen,false,false,true);}}>
            {unseen.length?(unseen.length===questions.length?"未回答の問題を始める":"未回答の続きから始める"):"全問解答済み"}
          </button>}
          <p className="kHint">{isTeacher?"生徒の初回結果を分野別に確認できます。":"全日程の未回答問題だけを試験日ごとに出題します。途中で終了しても続きから解けます。"}</p>
          <button className="kFull" style={{marginTop:12}} onClick={()=>{setReport(true);moveTop();}}>解答履歴・分野別分析</button>
        </section>
        <section>
          <h2>出題形式</h2>
          <div className="kTabs">
            {[[MC,"4択"],[ORDER,"並べ替え"]].map(([v,t])=>
              <button key={v} aria-pressed={v===type} onClick={()=>changeType(v)}>{t}
                <small>{questions.filter(x=>x.question_type===v).length}問</small></button>)}
          </div>
          <p className="kHint">{type===MC?"大問Ⅲ　5分 ÷ 8問 ＝ 1問37.5秒":"大問Ⅵ　5分 ÷ 4問 ＝ 1文75秒"}</p>
          <h2>出題範囲</h2>
          <select aria-label="出題範囲" value={scope} onChange={e=>{setScope(e.target.value);setReview(false);setEditing(false);setNotice("");}}>
            <option value="all">全日程からランダム</option>
            {sets.map(code=><option key={code} value={code}>{label(code)}</option>)}
          </select>
          <button className="kPrimary kFull" disabled={!items.length}
            onClick={()=>scope==="all"?start(shuffle(items),true):start(items)}>
            {scope==="all"?"ランダムに始める":"開始（"+items.length+"問）"}
          </button>
          <p className="kHint">{scope==="all"?"1問から、好きなだけ。いつでも終了できます。":"試験の問題番号順に出題します。途中で終了できます。"}</p>
        </section>
        {!logError && <section>
          <h2>間違えた問題モード</h2>
          <p className="kHint">全日程の{type===MC?"4択":"並べ替え"}で、直近の解答が誤答・わからない・時間切れの問題をランダムに復習します。{isTeacher?"先生の試し解きではリストは変わりません。":"正解した問題はリストから外れます。"}</p>
          <button className="kFull kPrimary" style={{margin:"12px 0 6px"}} disabled={!wrong.length}
            onClick={()=>{setEditing(false);setReview(false);start(shuffle(wrong),false,true);}}>
            {wrong.length?"間違えた問題だけ解く":"復習する問題はありません"}
          </button>
          <button className="kRow kLink" aria-expanded={review} onClick={()=>{setReview(!review);setEditing(false);}}>
            <strong>間違えリスト</strong><span>{wrong.length}問　{review?"閉じる":"見る"}</span>
          </button>
          {review && <div>
            {wrong.length>0 && <p className="kHint">下から1問ずつ選んで解くこともできます。</p>}
            {wrong.map(item=><div key={item.id} className="kRow kReview">
              <span>{title(item)}</span><button onClick={()=>start([item])}>1問解く</button>
            </div>)}
          </div>}
        </section>}
        {isTeacher && (editing ?
          <QuestionEditor questions={questions} type={type} scope={scope}
            onSave={saveQuestion} onClose={()=>setEditing(false)}/> :
          <button className="kFull" onClick={()=>{setEditing(true);setReview(false);setNotice("");}}>問題管理を開く</button>)}
      </>}
      {q && <section>
        <div className="kRow">
          <b>{firstPass?"初回チャレンジ ・ ":""}{q.question_type===MC?"4択":"並べ替え"}</b>
          {result?<b>所要時間 {elapsed(result.row)}</b>:<Timer key={deadline} deadline={deadline} expire={()=>submit("","timeout")}/>}
        </div>
        <div className="kRow kMeta"><span>{title(q)}</span>{retryMode?<b>間違えた問題</b>:!random && <b>{index+1} / {queue.length}</b>}</div>
        {!random && !retryMode && <progress value={index+Number(!!result)} max={queue.length} aria-label="解答数" />}
        {q.question_type===ORDER && <p>{q.question.split("\n").slice(0,-1).join(" ")}</p>}
        <p className="kEn" lang="en">{left}<b className="kGap">{q.question_type===ORDER && picked.length?
          arrangementWords(picked.map(i=>q.tokens[i]))+(picked.length<order.length?" ____":""):"____"}</b>{right}</p>
        {q.question_type===MC ? <div className="kChoices">
          {choices(q).map((c,i)=>
            <button key={i} disabled={!!result} onClick={()=>submit(c)}
              className={result?(c===q.answer?"kCorrect":c===result.selected?"kWrong":""):""}>
              <span>{kana[i]}</span> {c}
              {result && c===q.answer && <b> ✓</b>}
              {result && c===result.selected && !result.correct && <b> ×</b>}
            </button>)}
        </div> : !result && <WordBuilder key={q.id+":"+deadline} q={q} order={order}
          picked={picked} setPicked={setPicked} onSubmit={()=>submit("")}/>}
        {!result && <button className="kFull kEnd" onClick={()=>submit("","unknown")}>わからない</button>}
        {result && <div className="kSolution">
          <h2 role="status"><Verdict status={result.row.exam_outcome}>{result.correct?"正解！":names[result.row.exam_outcome]}</Verdict></h2>
          {result.correct && <div ref={correctNav}>{navigation}</div>}
          <h3>正解{q.question_type===MC?" ・ "+kana[choices(q).indexOf(q.answer)]+ "　"+q.answer:""}</h3>
          <p className="kEn" lang="en">{left}<strong>{q.answer}</strong>{right}</p>
          {q.explanation.translation && <p>{q.explanation.translation}</p>}
          <h3>考え方</h3><p style={{whiteSpace:"pre-line"}}>{q.explanation.reason}</p>
          {q.question_type===MC ? <>
            <h3>選択肢の解説</h3>
            {choices(q).map((c,i)=><p className="kWhy" key={i}>
              <b className={c===q.answer?"kOk":c===result.selected?"kNo":""}>{kana[i]}　{c}{c===q.answer?"（正解）":c===result.selected?"（あなたの解答）":""}</b>
              <br/>{q.explanation.options[i]}</p>)}
          </>:<>
            <h3>意識するまとまり</h3>
            <p className="kChunks">{q.explanation.chunks.split(/\s*\/\s*/).map((part,i)=>
              <span key={i}>{part}</span>)}</p>
          </>}
          <h3>文法のポイント</h3><p>{q.explanation.grammar}</p>
          {!result.correct && polarisLinks[q.id] && <PolarisPractice key={q.id}
            link={polarisLinks[q.id]} supabase={supabase} isTeacher={isTeacher}/>}
          {!result.correct && navigation}
        </div>}
        <button className="kFull kEnd" onClick={finish} disabled={saving||!!error}>ここで終了</button>
      </section>}
      {summary && <section>
        <h2>{summary.total===null||summary.answered===summary.total?"結果":"ここまでの結果"}</h2>
        <p className="kScore">正解 {summary.correct} / {summary.answered} 問</p>
        {retryMode && !isTeacher && (wrong.length
          ? <button className="kFull kPrimary" style={{marginBottom:12}} onClick={()=>start(shuffle(wrong),false,true)}>残った問題を解く（{wrong.length}問）</button>
          : <p>この形式の間違えた問題はすべて復習できました。</p>)}
        <button className="kPrimary kFull" onClick={()=>setSummary(null)}>
          {review?"間違えリストへ":"範囲選択へ"}</button>
      </section>}
    </main>
  </div>;
}

const styles = `
.kindai .kTimer{font-weight:700;font-variant-numeric:tabular-nums}
.kindai .kTotals{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0 20px}
.kindai .kTotals span{padding:6px 10px;border-radius:8px;background:#edf4ff}
.kindai .kStat{border-top:1px solid #dbe4f1;padding:12px 0;font-size:15px}
.kindai summary{cursor:pointer;min-height:42px;color:#16498f}

.kindai {background:#f5f7fb;min-height:100vh;margin:-8px;color:#182941;font:16px/1.65 system-ui,-apple-system,sans-serif;overflow-wrap:anywhere}
.kindai * {box-sizing:border-box}
.kindai main {max-width:760px;padding:16px clamp(12px,4vw,32px) 44px;margin:auto}
.kindai section {background:white;border:1px solid #dbe4f1;border-radius:16px;padding:clamp(16px,4vw,26px);margin:14px 0;box-shadow:0 2px 4px #14325906}
.kindai h1 {font-size:clamp(21px,5vw,28px);margin:16px 0 10px;line-height:1.4}
.kindai h1 span,.kindai .kSolution strong {color:#1b55ae}
.kindai h2 {font-size:18px;margin:0 0 10px}
.kindai h3 {font-size:16px;margin:14px 0 4px}
.kindai p {margin:5px 0 15px}
.kindai button,.kindai select,.kindai input,.kindai textarea {background:white;color:#203956;min-height:44px;border:1px solid #bdcce0;border-radius:10px;padding:10px 13px;cursor:pointer;font:inherit;line-height:1.4;max-width:100%}
.kindai button:disabled {cursor:default}
.kindai button:not(:disabled):active {transform:translateY(1px)}
.kindai :focus-visible {outline:3px solid #669cff;outline-offset:2px}
.kindai select,.kindai input,.kindai textarea {width:100%;margin:4px 0 16px}
.kindai input,.kindai textarea {cursor:text}
.kindai fieldset {min-width:0;border:none;margin:0;padding:0}
.kindai .kRow,.kindai .kActions,.kindai .kWords,.kindai .kChunks {display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.kindai .kRow {justify-content:space-between}
.kindai .kBack,.kindai .kLink {font-size:14px;color:#2458a6;background:transparent;border:none;padding:2px 0}
.kindai .kLink {width:100%;font-size:16px;min-height:34px}
.kindai .kTag {font-size:13px;color:#21549d;background:#e3ecfb;border-radius:6px;padding:3px 9px}
.kindai .kHint,.kindai .kMeta,.kindai .kReview {font-size:14px;color:#536680}
.kindai .kHint {margin:10px 0 0}
.kindai .kReview {border-top:1px solid #dae2ef;padding:11px 0 2px}
.kindai .kReview button {padding:6px 10px}
.kindai .kTabs {display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:4px 0 20px}
.kindai .kTabs button {font-weight:700}
.kindai .kTabs small {display:block;font-weight:500;font-size:13px;margin-top:3px}
.kindai .kTabs [aria-pressed=true] {color:#194fbb;background:#edf4ff;border-color:#2663cb;box-shadow:inset 0 0 0 1px #2663cb}
.kindai .kPrimary {background:#235fc9;color:white;border-color:#235fc9;min-height:48px;font-weight:650}
.kindai .kFull {display:block;width:100%}
.kindai .kEnd {margin-top:14px;font-size:14px}
.kindai progress {width:100%;height:7px;accent-color:#2464cc;display:block;margin:9px 0 18px}
.kindai .kEn {font-size:19px;line-height:1.6;margin:10px 0 20px}
.kindai .kGap {color:#2658b8;border-bottom:2px solid #6598e2}
.kindai .kRelated {background:#f1f6ff;border:1px solid #c9dcf9;border-radius:12px;padding:14px;margin:18px 0}
.kindai .kRelated>.kFull {color:#174f9f;border-color:#729ed7;font-weight:700}
.kindai .kRelated .kFull {margin-top:10px}
.kindai .kPolaris {width:min(500px,94vw);box-sizing:border-box;max-height:90dvh;overscroll-behavior:contain;border:none;border-radius:16px;color:#182941;padding:18px}
.kindai .kPolaris::backdrop {background:#11294a99}
.kindai .kPolaris .kRow {justify-content:space-between}
.kindai .kChoices {display:grid;gap:9px}
.kindai .kChoices button {text-align:left;min-height:50px;font-size:17px}
.kindai .kChoices button span {font-size:14px;color:#526b8e;margin-right:8px}
.kindai .kUnit {display:inline-flex;max-width:100%;gap:2px;align-items:stretch}
.kindai .kUnit button {min-width:0;overflow-wrap:anywhere}
.kindai .kUnit button:first-child:not(:only-child),.kindai .kUnit button:last-child {flex-shrink:0;max-width:100%}
.kindai .kUnit button.kLinked,.kindai .kDraft {background:#e0f5ed;color:#145646}
.kindai .kUnit button.kLinked:first-child {flex-shrink:1}
.kindai .kDraft {padding:12px;margin:10px 0;border-radius:12px;font-size:14px}
.kindai .kDraft strong {display:block;margin:12px 0;font-size:18px}
.kindai .kWords {margin:6px 0 18px}
.kindai .kWords button {background:#f2f6fd;padding:9px 12px}
.kindai .kWords :disabled,.kindai .kActions :disabled,.kindai .kBack:disabled,.kindai .kPrimary:disabled {opacity:.48}
.kindai .kActions button {flex:1 0 auto}
.kindai .kSolution {border-top:1px solid #dbe4f1;margin-top:20px;padding-top:14px}
.kindai .kVerdict {display:inline-block;white-space:nowrap;padding:2px 9px;margin:2px 0;border:1px solid #c6d0db;border-radius:7px;line-height:1.45;font-weight:700;color:#48586c;background:#f4f6f9}
.kindai .kCorrect,.kindai .kVerdict[data-result="correct"] {background:#e5f1ff;border-color:#5596e5;color:#104c9a}
.kindai .kWrong,.kindai .kVerdict[data-result="wrong"] {background:#ffe9ed;border-color:#e46a77;color:#a3152c}
.kindai .kOk {color:#104c9a}
.kindai .kNo {color:#a3152c}
.kindai [role=alert] {color:#aa321f}
.kindai .kSolution h2,.kindai .kScore {font-size:23px;font-weight:700}
.kindai .kWhy {font-size:15px}
.kindai .kChunks span {background:#eaf2ff;color:#163f83;border-radius:6px;padding:4px 9px}
`;
