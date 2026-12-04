import test from 'node:test';
import assert from 'node:assert/strict';
import { visits, cases, summarize, origins } from '../../admin/desk-lib.js';
const uid = '12abcdef-0000-0000-0000-123456789abc';
test('Нэг UB цагийг вэб, чат, гараар бүртгэсэн ч нэг мөр. Ирц, эх үүсвэр ба захиалсан суваг тусдаа.', () => {
  const rows = visits([{id:'w',source:'ub',ubId:uid,liveStatus:'cancelled',date:'2026-12-04',service:'Demo',origin:'google'}],
    [{id:'c',bookingId:uid.toUpperCase(),date:'2026-12-02',status:'confirmed',serviceName:'Demo'}],
    [{id:'ub_' + uid,manual:true,channel:'phone',origin:'reel',attendance:'missed',client:'DEMO'}]);
  assert.equal(rows.length,1);
  assert.deepEqual([rows[0].channel,rows[0].date,rows[0].status,rows[0].client],['messenger','2026-12-04','cancelled','DEMO']);
  assert.deepEqual(summarize(rows,'origin',origins),[{label:'Рийл',count:1,confirmed:0,cancelled:1,arrived:0}]);
});
test('Онлайн хуулбар дангаараа баталгаажилт болохгүй, холбоогүй хүсэлтүүд тусдаа', () => {
  const rows = visits([{id:'web',source:'ub',status:'new',ubId:uid},{id:'request',status:'new'}],
    [{id:'chat',status:'pending_payment'}],[{id:'no-base',manual:false},{id:'phone',manual:true,channel:'phone',recordedStatus:'confirmed',attendance:'arrived'}]);
  assert.equal(rows.length,4);
  assert.equal(rows.find(r=>r.id==='ub_'+uid).status,'unknown');
  assert.deepEqual(summarize(rows,'origin',origins),[{label:'Тодорхойгүй',count:4,confirmed:1,cancelled:0,arrived:1}]);
});
test('Чатын гомдлыг шийдсэн бол дахин шинэ санал гэж тоолохгүй', () => {
  const rows = cases([{id:'a'},{id:'b'}],[{id:'draft_a',state:'closed'}]);
  assert.equal(rows.length,2);
  assert.equal(rows.filter(r=>r.state==='open').length,1);
});
