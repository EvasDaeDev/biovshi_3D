// Pair a slider and keyboard input without replacing a focused DOM node.
export function pairNumber(number,range,{onValue,onEnd=()=>{}}){
 let last=Number(number.value);
 function set(value){last=value;number.value=String(value);range.value=String(value);}
 function apply(input){
  const value=input.valueAsNumber;
  if(!Number.isFinite(value)||!input.validity.valid)return;
  if(value===last)return;
  if(onValue(value)===false)return;
  last=value;
  if(input===range)number.value=String(value);else range.value=String(value);
 }
 number.oninput=()=>apply(number);range.oninput=()=>apply(range);
 function finish(input,commit=true){if(commit)apply(input);set(last);onEnd();}
 number.onchange=()=>finish(number);number.onblur=()=>finish(number,false);
 range.onchange=()=>finish(range);range.onblur=()=>finish(range,false);
 number.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();finish(number);number.blur();}};
 return {set,disable(value){number.disabled=range.disabled=value;}};
}
export function anglePair(box,name,min,max,value,disabled,onValue,onEnd){
 const row=document.createElement('label'),caption=document.createElement('span'),range=document.createElement('input'),number=document.createElement('input'),fields=document.createElement('span');
 caption.textContent=name;fields.className='number-pair';
 for(const [input,type] of [[range,'range'],[number,'number']]){
  input.type=type;input.min=String(min);input.max=String(max);input.step='any';input.value=String(value);input.disabled=disabled;
 }
 range.setAttribute('aria-label',name+' — ползунок');number.setAttribute('aria-label',name+' — градусы');
 fields.append(range,number);row.append(caption,fields);box.append(row);
 return pairNumber(number,range,{onValue,onEnd});
}

// Add an editable numeric field next to an existing range control.
export function addRangeNumber(range,label,onValue){
 const number=document.createElement('input'),fields=document.createElement('span');fields.className='number-pair';number.type='number';
 for(const field of ['min','max','step'])number[field]=range[field];
 number.value=range.value;number.id=range.id+'-number';number.setAttribute('aria-label',label);
 range.replaceWith(fields);fields.append(range,number);
 return pairNumber(number,range,{onValue});
}
