const people=[[1,'Анна','Москва'],[2,'Иван','Казань'],[3,'Олег','Москва'],[4,'Маша','Омск'],[5,'Лев','Казань'],[6,'Анна','Тула']]
const sales=[[1,1,1200,'paid','03-01'],[2,2,800,'paid','03-05'],[3,1,600,'paid','03-10'],[4,3,2000,'paid','03-12'],[5,4,700,'new','03-15'],[6,2,1000,'paid','02-27'],[7,5,5000,'cancelled','03-20'],[8,1,2000,'paid','04-01'],[9,3,400,'new','04-01'],[10,5,900,'paid','04-02'],[11,2,300,'new','04-02']].map(r=>[...r.slice(0,4),'2026-'+r[4]])
function worker(){
self.onmessage=async({data:[people,sales,sql,key,ordered,check]})=>{
try{
const S=await initSqlJs()
function run(q,hidden){
const db=new S.Database()
db.run('CREATE TABLE customers(id INTEGER PRIMARY KEY,name TEXT,city TEXT); CREATE TABLE orders(id INTEGER PRIMARY KEY,customer_id INTEGER,amount INTEGER,status TEXT,created TEXT)')
for(let r of people)db.run('INSERT INTO customers VALUES(?,?,?)',r)
for(let r of sales)db.run('INSERT INTO orders VALUES(?,?,?,?,?)',r)
if(hidden)db.run("INSERT INTO customers VALUES(7,'Лев','Омск'),(8,'Пётр','Тула'); INSERT INTO orders VALUES(12,7,4500,'paid','2026-03-31'),(13,2,200,'paid','2026-03-31'),(14,5,500,'paid','2026-03-01'),(15,4,10,'cancelled','2026-04-04'),(16,6,400,'paid','2026-03-11')")
db.run('PRAGMA query_only=ON')
let out
for(let st of db.iterateStatements(q)){
if(out)throw Error('Оставь один запрос.')
out={columns:st.getColumnNames(),values:[]}
while(st.step()){
if(out.values.length>=500)throw Error('Больше 500 строк. Проверь условие соединения.')
out.values.push(st.get())
}}
db.close()
if(!out?.columns.length)throw Error('Нужен запрос SELECT.')
return out
}
function same(a,b){
const rows=o=>{let v=o.values.map(r=>JSON.stringify(r));return JSON.stringify(ordered?v:v.sort())}
return a.columns.length===b.columns.length&&rows(a)===rows(b)
}
if(!/^\s*(select|with)\b/i.test(sql.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g,' ')))throw Error('Начни с SELECT или WITH.')
let actual=run(sql,false),expected=check&&run(key,false)
let state=!check?'run':!same(actual,expected)?'wrong':same(run(sql,true),run(key,true))?'ok':'hidden'
postMessage({actual,expected,state})
}catch(e){postMessage({error:e.message})}
}}
