import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync,readdirSync} from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const root=path.resolve(import.meta.dirname,'../src');
function files(directory:string):string[]{
  return readdirSync(directory,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?files(path.join(directory,entry.name)):entry.name.endsWith('.ts')?[path.join(directory,entry.name)]:[]);
}
test('domain and application cannot depend on Chrome, presentation or infrastructure',()=>{
  for(const layer of ['domain','application'])for(const file of files(path.join(root,layer))){
    const source=ts.createSourceFile(file,readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
    for(const statement of source.statements){
      if(!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier))continue;
      const destination=path.relative(root,path.resolve(path.dirname(file),statement.moduleSpecifier.text)).replaceAll('\\','/');
      const allowed=layer==='domain'?destination.startsWith('domain/'):destination.startsWith('domain/')||destination.startsWith('application/');
      assert.ok(allowed,`${path.relative(root,file)} imports an outer layer: ${destination}`);
    }
    function inspect(node:ts.Node){
      if(ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression))assert.notEqual(node.expression.text,'chrome',`${file}: Chrome API belongs to an adapter`);
      ts.forEachChild(node,inspect);
    }
    inspect(source);
  }
});
test('presentation controllers and views depend on ports, never concrete browser/network adapters',()=>{
  for(const file of files(path.join(root,'presentation'))){
    const source=ts.createSourceFile(file,readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
    for(const statement of source.statements){
      if(!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier))continue;
      const destination=path.relative(root,path.resolve(path.dirname(file),statement.moduleSpecifier.text)).replaceAll('\\','/');
      assert.match(destination,/^(?:domain|application|presentation)\//,`${file} imports ${destination}`);
    }
  }
});
