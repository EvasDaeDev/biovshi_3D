// Shared tab entry and same-origin session bridge; old stand URLs remain testable.
export function embeddedEditor(){return new URLSearchParams(location.search).get('embedded')==='1';}
export function registerEditorSession(api){
 window.editorSession=api;
 if(embeddedEditor()&&parent!==window)parent.postMessage({type:'editor-ready'},location.origin);
}
export function notifyEditorModified(){
 if(embeddedEditor()&&parent!==window)parent.postMessage({type:'editor-modified'},location.origin);
}
