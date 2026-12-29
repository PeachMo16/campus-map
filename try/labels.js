// Localize interface text before populating it with the student's data.
const en=new URLSearchParams(location.search).get('lang')==='en';
if(en)document.querySelector('[data-home]')?.setAttribute('href','../index.html?lang=en');
const tr=(zh,eng)=>en?eng:zh;
const labels={
  'Seeya · 几点出发？':'Seeya · When to leave',
  '　几点出发？':' · When to leave',
  '四个项目':'All projects',
  '路线示意图':'Route diagram',
  '模拟封路':'Simulate closure',
  '不同情况下最晚几点出发':'Latest departure in each scenario',
  '正常通行':'Open','出发前知道':'Known early','走到才知道':'At the site',
  '已走':'Walked','接下来':'Next',
  '改出发时间':'Change departure','改路线或时间':'Edit trip',
  '每一段怎么走':'Step by step','哪段路最关键？':'Which closures matter most?',
  '按当前路线逐段试封一次，列出要原路折返的代价。点路段，在上方试走。':'We closed each link in turn. Choose one to see how the walk changes.',
  '这节课':'My class','对调起终点':'Swap ends','从哪儿走':'From','去哪儿':'To','准备出发':'Leaving at','上课时间':'Class starts',
  '只走无台阶路线':'Step-free only','提前到':'Arrive early',
  '西梯停运':'West lift out','东梯停运':'East lift out',
  '记下这次结果，稍后对比':'Save this result to compare later',
  '回到我的路线':'Back to my route','恢复换图前的路线':'Restore previous route',
  '画好后点「用这张图」，回到这里继续。':'Choose “Use this map” when you finish drawing.',
  '用自己的地图':'Use your own map','用':'Draw your route in the ','路线编辑器':'route editor',
  '画路、标电梯和距离，保存 JSON 后在这里打开。也能打开从这里导出的计划。':'. Mark lifts and distances, save the JSON and open it here. You can also reopen a saved plan.',
  '打开地图或计划':'Open a map or plan','导出当前计划':'Export plan',
  '换图会替换当前路线和对比结果。要留底可先导出，文件包含平面图及备注。试走记录单独导出。':'Switching maps replaces your route and comparison. Export first to keep a copy with your drawing and notes. Walk records export separately.',
  '标记已知的封路':'Mark known closures','勾选后，出发时就会避开这些路。恢复通行时取消勾选。':'Tick closed links to avoid them from the start. Untick as they reopen.',
  '记下还没解决的事':'Follow-up notes','下次打开时继续查看':'Remember for my next visit',
  '例如，问清东门晚上几点锁。':'When does the east door lock?',
  '自动保存在这台设备的浏览器中。':'Saved in this browser when storage is available.',
  '实际走一次，记下用时':'Time a real walk',
  '选好起终点，出发时点开始。走到教室后点完成，回想途中走错和求助的次数。只记录你手动确认的结果。':'Choose a route. Start the timer at departure and stop at the classroom. Note any wrong turns or requests for help, then save.',
  '开始计时':'Start timer','取消这次':'Cancel walk','走错几次':'Wrong turns','求助几次':'Requests for help',
  '结果':'Outcome','到达':'Arrived','中途停下':'Stopped early','哪里不清楚？':'What was unclear?',
  '保存这次试走':'Save walk','导出试走记录（JSON）':'Export walks (JSON)',
  '时间怎么算？':'How are times estimated?',
  '出发和上课按同一天算。步速每秒 1 米，电梯每段另加 75 秒，楼梯 20 秒。总用时向上取整到分钟，再扣除你想提前到的时间。':'Departure and class are on the same day. Walk at 1 m/s and add 75 seconds per lift or 20 per stair link. Round up once to whole minutes and allow for your desired early arrival.',
  '只走无台阶路线时会避开楼梯和未核实路段。双向通行、封路、坡道和距离按图上标注计算，实际通行请核实。电梯停运为手动设置，无实时数据。':'Step-free excludes stairs and unverified links. Routes use the map’s two-way links, closures, ramps and distances. Verify access in person. Lift outages are manual simulations.',
  '蓝绿色线是接下来要走的路线。橙色虚线是已经走过的路。叉号代表封路。':'Teal shows the way ahead. Orange dashes show the part already walked. Crosses mark closures.',
  '离线可用 · 地图和试走记录留在本机':'Works offline · Maps and walks stay on this device',
  '去真实校园地图 ↗':'Visit the real campus map ↗',
  '虚构校园':'Fictional campus','电车站':'Tram stop','岔口':'Fork','东侧路口':'East corner','西门':'West door','东门':'East door',
  '西梯口':'West lift','东梯口':'East lift','楼梯下':'Stairs L1','西梯二楼':'West L2','东梯二楼':'East L2','楼梯上':'Stairs L2','204 教室':'Room 204'
};
if(en){
  document.documentElement.lang='en';
  const changeLanguage=document.getElementById('language');
  changeLanguage.href='?lang=zh';
  changeLanguage.hreflang='zh';
  changeLanguage.textContent='中文';
  const walker=document.createTreeWalker(document.documentElement,NodeFilter.SHOW_TEXT);
  for(let node;node=walker.nextNode();){
    if(['SCRIPT','STYLE'].includes(node.parentNode.tagName))continue;
    if(Object.hasOwn(labels,node.data))node.data=labels[node.data];
    else if(/^\d+ 分钟$/.test(node.data))node.data=node.data.replace('分钟','min');
  }
  for(const attr of ['aria-label','placeholder','title'])for(const item of document.querySelectorAll('['+attr+']')){
    const value=item.getAttribute(attr);
    if(Object.hasOwn(labels,value))item.setAttribute(attr,labels[value]);
  }
}
