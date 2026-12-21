type Runtime={runtime:string;immutables:Record<string,{start:number;length:number}[]>};

// A compiler-inlined immutable may appear at several byte offsets. All its
// occurrences must agree, even when the deployed value differs from the template.
export function matchRuntime(code:string, artifact:Runtime){
  if(code.length!==artifact.runtime.length || code==="0x")return false;
  let masked=code.toLowerCase();
  const template=artifact.runtime.toLowerCase();
  for(const refs of Object.values(artifact.immutables)){
    let value:string|undefined;
    for(const {start,length} of refs){
      const i=2+2*start, end=i+length*2;
      const part=masked.slice(i,end);
      if(value!==undefined && part!==value)return false;
      value=part;
      masked=masked.slice(0,i)+template.slice(i,end)+masked.slice(end);
    }
  }
  return masked===template;
}
