  function setEditorLanguage(next) {
    zh=next;
    document.documentElement.lang=t('en','zh-CN');
    document.title=t('Route editor · Seeya','路线编辑器 · Seeya');
    $('zh').setAttribute('aria-pressed',String(zh));
    $('en').setAttribute('aria-pressed',String(!zh));
    text('back','← My route','← 回到我的路线');
    text('apply','Use this map','用这张图');
    text('editTitle','My floor plan','我的平面图');
    labelsEditor();
    text('privacy','PNG · JPEG · WebP ≤ 6 MB. Save JSON to keep a copy.','底图支持 PNG、JPEG、WebP，最大 6 MB。点「保存 JSON」可留一份。');
    if(host) {
      text('draftHint','Go back to keep this draft until you close or reload the page.','直接返回会保留草稿，直到关闭或刷新页面。');
    } else {
      text('draftHint','Save JSON first. Open the planner and choose “Use your own map” to load your file.','先保存 JSON，在路线页的「用自己的地图」里打开。');
      text('back','Open planner ↗','打开路线页 ↗');
      $('apply').hidden=true;
    }
  }
  function send(kind, map) {
    if (!host || parent===window) return;
    parent.postMessage({channel:'seeya.editor.1',token:host.token,kind,map},host.origin==='null'?'*':host.origin);
  }
  $('back').onclick=()=>{
    if(host)send('back');
    else window.open('./index.html?lang='+t('en','zh'),'_blank','noopener');
  };
  $('apply').onclick=()=>{
    if(!host)return;
    if(drawing.points.length<2 || !drawing.start || !drawing.end || drawing.start===drawing.end) {
      text('notice','Mark two different points as start and end.','请在图上选两个不同的点作为起点和终点。');
      $('notice').scrollIntoView({block:'center'});return;
    }
    send('use',readMap(drawing));
  };
  $('en').onclick=()=>setEditorLanguage(false);
  $('zh').onclick=()=>setEditorLanguage(true);
  if(host) drawing=host.map?readMap(host.map):{...blankMap(),stepFree:host.stepFree};
  setEditorLanguage(zh);
  send('ready');
})();
