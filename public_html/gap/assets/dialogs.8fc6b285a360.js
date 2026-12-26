// Focus the modal heading, never an input on opening. Android must not pan/zoom
// the page or raise its keyboard just to show an account or action panel.
export function openDialog(node){
 if(!node||node.open)return;
 const heading=node.querySelector('h2');
 const focus=heading||node;
 focus.tabIndex=-1;focus.setAttribute('autofocus','');
 try{node.showModal();stack.push(node);node.scrollTop=0;focus.focus({preventScroll:true});}
 finally{focus.removeAttribute('autofocus');}
}

const stack=[];
globalThis.document?.addEventListener('close',e=>{const i=stack.indexOf(e.target);if(i>=0)stack.splice(i,1);},true);
export function topDialog(){return [...stack].reverse().find(d=>d.open)||Array.from(document.querySelectorAll('dialog[open]')).pop();}
