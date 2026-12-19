import React, { useEffect, useMemo, useState } from "react";

const box = {border:"1px solid #dbe2ea", borderRadius:12, padding:16, marginBottom:14, background:"#fff"};
const button = {border:"1px solid #aab7c8", borderRadius:8, padding:"9px 14px", margin:4, cursor:"pointer", background:"#f5f8fc", color:"#17243a"};
const active = {...button, background:"#2458a6", color:"#fff"};
const field = {width:"100%", boxSizing:"border-box", padding:9, margin:"5px 0 12px", border:"1px solid #aab7c8", borderRadius:6};
const shuffle = (items) => {
  const out = [...items];
  for (let i=out.length-1;i>0;i--) {
    const j=Math.floor(Math.random()*(i+1)); [out[i],out[j]]=[out[j],out[i]];
  }
  return out;
};
const choicesOf = q => [q.choice1,q.choice2,q.choice3,q.choice4];
const examLabel = code => code.replace(/^(\d{4})([AB])0(\d)(\d\d)$/, "$1 前期$2 $3/$4");
const label = q => examLabel(q.exam_set) + " ・ " + q.exam_number;
const join = tokens => tokens.join(" ").replace(/\s+([,.;:!?])/g,"$1");

export default function PastExamView({supabase, logs, onLog, onBack, isTeacher}) {
  const [questions,setQuestions]=useState([]);
  const [type,setType]=useState("multiple_choice");
  const [scope,setScope]=useState("all");
  const [queue,setQueue]=useState([]);
  const [index,setIndex]=useState(0);
  const [picked,setPicked]=useState([]);
  const [order,setOrder]=useState([]);
  const [result,setResult]=useState(null);
  const [done,setDone]=useState(false);
  const [count,setCount]=useState(0);
  const [total,setTotal]=useState(0);
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(true);
  const [editing,setEditing]=useState(false);
  const [draft,setDraft]=useState(null);
  const [saving,setSaving]=useState(false);
  async function load() {
    setLoading(true); setError("");
    let rows=[];
    for(let start=0;;start+=500) {
      const {data,error:e}=await supabase.from("questions").select("*").not("exam_set","is",null).order("id").range(start,start+499);
      if(e) {setError("問題を読み込めませんでした: "+e.message);break;}
      rows.push(...(data||[])); if((data||[]).length<500) break;
    }
    setQuestions(rows); setLoading(false);
  }
  useEffect(()=>{load();},[]);
  const sets=useMemo(()=>[...new Set(questions.map(q=>q.exam_set))].sort(),[questions]);
  const latest=useMemo(()=>{
    const map=new Map();
    [...logs].sort((a,b)=>new Date(b.answered_at)-new Date(a.answered_at)).forEach(l=>{
      if(!map.has(l.question_id)) map.set(l.question_id,l);
    }); return map;
  },[logs]);
  const wrong=questions.filter(q=>latest.get(q.id)?.is_correct===false && q.question_type===type);
  const q=queue[index];
  function resetQuestion(item) {
    setPicked([]); setResult(null);
    setOrder(item?.question_type==="rearrange" ? shuffle((item.tokens||[]).map((t,i)=>({t,i}))) : []);
  }
  function start(items) {
    if(!items.length) return;
    setQueue(items);setTotal(items.length);setIndex(0);setCount(0);setDone(false);setError("");resetQuestion(items[0]);
  }
  function startScope() {
    if(scope==="wrong") return;
    const items=questions.filter(q=>q.question_type===type && (scope==="all" || q.exam_set===scope));
    if(scope==="all") start(shuffle(items));
    else start(items.sort((a,b)=>String(a.exam_number).localeCompare(String(b.exam_number),undefined,{numeric:true})));
  }
  async function submit(choice) {
    if(result || !q) return;
    const selected=type==="rearrange" ? join(picked.map(i=>order.find(x=>x.i===i).t)) : choice;
    const correct=type==="rearrange"
      ? selected===q.answer && picked.length===order.length : selected===q.answer;
    setResult({selected,correct}); if(correct) setCount(n=>n+1);
    const row={question_id:q.id,selected_choice:selected,correct_answer:q.answer,is_correct:correct,unit:q.unit};
    const {data,error:e}=await supabase.from("answer_logs").insert([row]).select().single();
    if(e) setError("解答履歴を保存できませんでした: "+e.message);
    else onLog(data);
  }
  function next() {
    if(index+1>=queue.length) {setDone(true);setQueue([]);return;}
    setIndex(index+1);resetQuestion(queue[index+1]);
  }
  function stop() {setQueue([]);setDone(false);setResult(null);setError("");}
  function newDraft(item) {
    setDraft(item ? {...item, tokens:JSON.stringify(item.tokens||[]), explanation:JSON.stringify(item.explanation||{},null,2)} :
      {id:"KNEW-"+crypto.randomUUID(),exam_set:"",exam_number:"",question_type:type,question:"",choice1:"",choice2:"",choice3:"",choice4:"",answer:"",unit:"近畿大 過去問",tokens:"[]",explanation:'{\n  "reason": "",\n  "grammar": "",\n  "options": []\n}'});
    setError("");
  }
  async function saveDraft(e) {
    e.preventDefault();
    try {
      const row={...draft,tokens:JSON.parse(draft.tokens),explanation:JSON.parse(draft.explanation)};
      if(!row.exam_set || !row.exam_number || !row.question || !row.answer || !row.explanation.reason || !row.explanation.grammar)
        throw Error("試験名、番号、問題、正解、解説、文法を入力してください。");
      if(row.question_type==="multiple_choice" && (!choicesOf(row).every(Boolean) || new Set(choicesOf(row)).size!==4 || !choicesOf(row).includes(row.answer) || row.explanation.options?.length!==4))
        throw Error("異なる4選択肢、正解と一致する選択肢、4つの選択肢解説が必要です。");
      if(row.question_type==="rearrange" && (!Array.isArray(row.tokens) || !row.tokens.length || !row.explanation.chunks?.length))
        throw Error("語句の配列とまとまりの解説が必要です。");
      delete row.created_at;
      setSaving(true);
      const {error:e}=await supabase.from("questions").upsert(row,{onConflict:"id"});
      if(e) throw Error(e.message);
      setDraft(null); await load();
    } catch(e) {setError(e.message);} finally {setSaving(false);}
  }
  return <main style={{maxWidth:920,margin:"auto",padding:16,color:"#17243a"}}>
    <button style={button} onClick={onBack}>通常の練習に戻る</button>
    <h1>近畿大学 過去問モード</h1>
    {error && <p role="alert" style={{color:"#a11"}}>{error}</p>}
    {loading && <p>読み込み中…</p>}
    {!q && !done && <>
      <section style={box}>
        <h2>出題形式</h2>
        {[["multiple_choice","4択"],["rearrange","並べ替え"]].map(([v,t])=><button key={v} style={type===v?active:button} onClick={()=>{setType(v);setScope("all");}}>{t}</button>)}
        <h2>出題範囲</h2>
        <select style={field} value={scope} onChange={e=>setScope(e.target.value)}>
          <option value="all">全試験からランダム</option>
          {sets.map(s=><option key={s} value={s}>{examLabel(s)}</option>)}
          <option value="wrong">間違えた問題（{wrong.length}問）</option>
        </select>
        {scope!=="wrong" && <button style={active} onClick={startScope} disabled={loading || !questions.some(x=>x.question_type===type && (scope==="all" || scope===x.exam_set))}>開始（{questions.filter(x=>x.question_type===type && (scope==="all" || scope===x.exam_set)).length}問）</button>}
      </section>
      {scope==="wrong" && <section style={box}><h2>間違えリスト</h2>
        {!wrong.length && <p>現在、間違えリストに問題はありません。</p>}
        {wrong.map(item=><div key={item.id} style={{borderTop:"1px solid #ddd",padding:8}}>
          {label(item)} <button style={button} onClick={()=>start([item])}>1問解く</button>
        </div>)}
      </section>}
      {isTeacher && <section style={box}>
        <button style={button} onClick={()=>{setEditing(!editing);setDraft(null);}}>問題管理を{editing?"閉じる":"開く"}</button>
        {editing && <>
          <button style={button} onClick={()=>newDraft(null)}>新規登録</button>
          <select style={field} value="" onChange={e=>newDraft(questions.find(x=>x.id===e.target.value))}>
            <option value="" disabled>編集する問題を選択</option>
            {questions.map(x=><option key={x.id} value={x.id}>{label(x)}</option>)}
          </select>
          {draft && <form onSubmit={saveDraft}>
            {["exam_set","exam_number","unit","question","choice1","choice2","choice3","choice4","answer","tokens","explanation"].map(k=>
              <label key={k} style={{display:"block"}}>{({exam_set:"試験コード",exam_number:"問題番号",unit:"分類",question:"問題文",answer:"正解",tokens:"並べ替え語句（JSON配列）",explanation:"解説（JSON：reason / grammar / options または chunks）"})[k]||k}
                <textarea style={field} rows={k==="question"||k==="explanation"?5:1} value={draft[k]||""} onChange={e=>setDraft({...draft,[k]:e.target.value})}/>
              </label>)}
            <select style={field} value={draft.question_type} onChange={e=>setDraft({...draft,question_type:e.target.value})}>
              <option value="multiple_choice">4択</option><option value="rearrange">並べ替え</option>
            </select>
            <button style={active} disabled={saving}>保存</button>
          </form>}
        </>}
      </section>}
    </>}
    {q && <section style={box}>
      <p>{label(q)}　{index+1} / {queue.length}</p>
      <div style={{whiteSpace:"pre-wrap",lineHeight:1.7}}>{q.question}</div>
      {q.question_type==="multiple_choice" ?
        choicesOf(q).map((c,i)=><div key={i}><button style={{...button,width:"98%",textAlign:"left",whiteSpace:"normal",
          ...(result && c===q.answer?{background:"#d9f5df"}:{}),
          ...(result && c===result.selected && !result.correct?{background:"#ffe0df"}:{})}}
          disabled={!!result} onClick={()=>submit(c)}>{["ア","イ","ウ","エ"][i]}　{c}</button></div>)
        : <>
          <h3>組み立てた語句</h3>
          <div>{picked.map(i=><button key={i} style={active} disabled={!!result} onClick={()=>setPicked(picked.filter(j=>j!==i))}>{order.find(x=>x.i===i).t} ×</button>)}</div>
          <h3>語句を順に選択</h3>
          <div>{order.map(x=><button key={x.i} style={button} disabled={!!result||picked.includes(x.i)} onClick={()=>setPicked([...picked,x.i])}>{x.t}</button>)}</div>
          {!result && <button style={active} disabled={picked.length!==order.length} onClick={()=>submit("")}>答え合わせ</button>}
        </>}
      {result && <div style={{...box,marginTop:16,background:"#f4f7fb"}}>
        <h2>{result.correct?"正解！":"不正解"}</h2><p><b>正解：</b>{q.question_type==="rearrange" ? q.question.split("\n").at(-1).replace("____",q.answer) : q.answer}</p>
        <h3>考え方</h3><p>{q.explanation?.reason}</p>
        {q.question_type==="multiple_choice" && <><h3>選択肢の解説</h3>
          {choicesOf(q).map((c,i)=><p key={i}><b>{["ア","イ","ウ","エ"][i]}{c===q.answer?"（正解）":""}</b>：{q.explanation?.options?.[i]}</p>)}</>}
        {q.question_type==="rearrange" && <><h3>意識するまとまり</h3><p>{q.explanation?.chunks}</p></>}
        <h3>文法のポイント</h3><p>{q.explanation?.grammar}</p>
        <button style={active} onClick={next}>{index+1===queue.length?"結果を見る":"次の問題"}</button>
      </div>}
      <button style={button} onClick={stop}>いつでも終了</button>
    </section>}
    {done && <section style={box}><h2>終了</h2><p>正解 {count} / {total} 問</p><button style={button} onClick={stop}>範囲選択へ</button></section>}
  </main>;
}
