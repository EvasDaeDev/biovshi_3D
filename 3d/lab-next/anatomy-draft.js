export const anatomyDraftKey=type=>'eccepry:anatomy-editor:v1:'+type;
export function readAnatomyDraft(storage,type,baseline){
 const raw=storage.getItem(anatomyDraftKey(type));if(raw===null)return null;
 const value=JSON.parse(raw);
 if(value.schemaVersion!==1||value.unitType!==type||value.baseline!==baseline)throw Error('Черновик относится к другой версии анатомии. Экспортируйте или сбросьте его.');
 return value;
}
export function saveAnatomyDraft(storage,type,baseline,anatomy,behavior){
 storage.setItem(anatomyDraftKey(type),JSON.stringify({schemaVersion:1,unitType:type,baseline,anatomy,behavior}));
}
export function clearAnatomyDraft(storage,type){storage.removeItem(anatomyDraftKey(type));}
