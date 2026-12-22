#include <algorithm>
#include <array>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <iostream>
#include <sstream>
#include <stdexcept>
#include <string>
#include <thread>
#include <unordered_map>
#include <vector>
#include <unistd.h>
#include <sys/wait.h>
#include <sys/resource.h>
#include <sys/stat.h>
#include <signal.h>
using namespace std;
using Clock=chrono::steady_clock;
using I=int64_t;
constexpr int N=1000000,P=N/2;
struct Row {int i,g,a;};
struct Pair {I count=0, cents=0;};
using Hash=unordered_map<int,Pair>;
struct Dense {
 array<I,1000> counts{},sums{};
 void add(int k,I n,I v){counts.at(k)+=n;sums.at(k)+=v;}
 Pair get(int k)const{return {counts[k],sums[k]};}
};
void check(bool b,string m){if(!b)throw runtime_error(m);}
inline void check(bool ok,const char* reason){if(!ok)throw runtime_error(reason);}
double elapsed(Clock::time_point t){return chrono::duration<double,milli>(Clock::now()-t).count();}
void put(string f,string s){
 ofstream out(f+".tmp",ios::binary);out<<s;out.close();
 check(out.good()&&rename((f+".tmp").c_str(),f.c_str())==0,"write "+f);
}
Row expected(int i){return {i,(37*i+17)%1000,int(1+(7919LL*i+23)%100000)};}
void generate(){
 ofstream f("txn.csv");for(int i=0;i<N;i++){auto r=expected(i); f<<i<<','<<r.g<<','<<r.a<<'\n';}f.close();check(f.good(),"dataset");
}
Row parse(const string&s,int idx){
 const char *p=s.data(),*end=p+s.size();
 auto val=[&](){int x=0;check(p<end&&*p>='0'&&*p<='9',"invalid input");while(p<end&&*p>='0'&&*p<='9'){check(x<=1000000,"number range");x=10*x+(*p++-'0');}return x;};
 int i=val();check(p<end&&*p++==',',"separator");int g=val();check(p<end&&*p++==',',"separator");int a=val();
 check(p==end&&i==idx&&g<1000&&a>0&&a<=100000,"row sequence or domain");return {i,g,a};
}
template<class T>string canon(const T& v){
 string out;I count=0;
 for(int k=0;k<1000;k++){
  Pair p;
  if constexpr(is_same_v<T,Dense>)p=v.get(k);else if(auto it=v.find(k);it!=v.end())p=it->second;
  if(p.count){count+=p.count;out+=to_string(k)+","+to_string(p.count)+","+to_string(p.cents)+"\n";}
 }return out;
}
template<class T>void add(T& t,int k,I n,I a){
 if constexpr(is_same_v<T,Dense>)t.add(k,n,a);else {auto& p=t[k];p.count+=n;p.cents+=a;}
}
struct Snap {Hash data;streamoff pos=0;string marker;};
Snap capture(string marker){
 ifstream f("txn.csv");string line;Snap s;s.marker=marker;
 for(int i=0;i<P;i++){check(bool(getline(f,line)),"truncated");auto r=parse(line,i);add(s.data,r.g,1,r.a);}
 s.pos=f.tellg();put("prefix.csv",canon(s.data));return s;
}
void metrics(const string& name,double ms,string details,clock_t start){
 rusage u{};getrusage(RUSAGE_SELF,&u);
 I rss=u.ru_maxrss;
 #ifdef __APPLE__
 rss/=1024;
 #endif
 ostringstream o;o<<"{\"ms\":"<<ms<<",\"cpuMs\":"<<1000.*(clock()-start)/CLOCKS_PER_SEC<<",\"rssKiB\":"<<rss<<",\"pid\":"<<getpid()<<details<<"}";
 put(name+".json",o.str());
}
template<class T>void resume(const Snap& s,string name,int index,int delta,int shift=0){
 auto t=Clock::now();auto cpu=clock();T agg{};
 for(auto [k,v]:s.data)add(agg,k,v.count,v.cents);
 check(canon(agg)==canon(s.data),"state conversion");
 ifstream f("txn.csv");f.seekg(s.pos);string line;
 vector<I> prefix;if(name=="D"||name=="J"){prefix.reserve(P+1);prefix.push_back(0);}
 int edits=0;
 for(int i=P+shift;i<N;i++){
  check(bool(getline(f,line)),"truncated continuation");auto r=parse(line,i);
  if(name=="J"&&i==index){r.a+=delta;check(r.a>=1&&r.a<=100000&&delta!=0,"bad edit");edits++;}
  add(agg,r.g,1,r.a);if(!prefix.empty())prefix.push_back(prefix.back()+r.a);
 }
 check(!getline(f,line)&&edits==(name=="J"?1:0),"unexpected input");
 put(name+".csv",canon(agg));double ms=elapsed(t);
 if(!prefix.empty())put(name+".bin",string((char*)prefix.data(),prefix.size()*sizeof(I)));
 metrics(name,ms,",\"marker\":\""+s.marker+"\",\"offset\":"+to_string(s.pos),cpu);
}
void runBranch(const Snap& s,string role,int i,int delta,int shift=0){
 if(role=="H"||role=="R")resume<Hash>(s,role,0,0,shift);
 else if(role=="D"||role=="J")resume<Dense>(s,role,i,delta,shift);
 else throw runtime_error("branch role");
}
// Read the edit only in J, after fork. Siblings cannot inherit it from the parent.
void local(const Snap& s,int shift){
 for(string role:{"H","D","J","R"}){
  auto start=Clock::now();pid_t pid=fork();check(pid>=0,"fork failed");
  if(pid==0){
   try{
    int i=0,d=0;
    if(role=="J")check(bool(cin>>i>>d),"missing edit");else close(STDIN_FILENO);
    runBranch(s,role,i,d,shift);_exit(0);
   }catch(exception&e){cerr<<e.what()<<endl;_exit(1);}
  }
  int status=0;check(waitpid(pid,&status,0)==pid&&WIFEXITED(status)&&WEXITSTATUS(status)==0,"branch failed");
  put(role+".wall",to_string(elapsed(start)));
 }
}
template<class T>void benchmark(string name,int workers,int batch,bool adaptive){
 check(workers>=1&&workers<=2&&batch>=1&&batch<=8000,"bounds");
 auto c=clock();auto t=Clock::now();
 ifstream f("txn.csv");string line;int n=0;vector<Row>buf;buf.reserve(8000);
 T a{},b{};int batches=0;vector<int>changes;
 if(workers==2){
  vector<Row>rows;rows.reserve(N);while(getline(f,line))rows.push_back(parse(line,n++));
  check(n==N,"count");auto part=[&](int l,int u,T& map){for(int j=l;j<u;j+=batch)for(int i=j;i<min(j+batch,u);i++)add(map,rows[i].g,1,rows[i].a);};
  thread other(part,P,N,ref(b));part(0,P,a);other.join();
  for(int k=0;k<1000;k++){Pair q;if constexpr(is_same_v<T,Dense>)q=b.get(k);else q=b[k];add(a,k,q.count,q.cents);}
 }else if(batch==1){
  while(getline(f,line)){auto r=parse(line,n++);add(a,r.g,1,r.a);}
 }else{
  while(n<N){
   auto before=Clock::now();buf.clear();
   for(int k=0;k<batch&&getline(f,line);k++)buf.push_back(parse(line,n++));
   check(!buf.empty(),"batch truncated");
   for(auto&r:buf)add(a,r.g,1,r.a);batches++;
   if(adaptive){double ms=elapsed(before);int old=batch;if(ms<2)batch=min(8000,batch*2);if(ms>8)batch=max(250,batch/2);if(old!=batch)changes.push_back(batch);}
  }check(!getline(f,line),"extra rows");
 }
 check(n==N,"count");put(name+".csv",canon(a));double ms=elapsed(t);
 string hist;for(auto v:changes)hist+=(hist.empty()?"":",")+to_string(v);
 metrics(name,ms,",\"batches\":"+to_string(batches)+",\"batchChanges\":["+hist+"]",c);
}
string waitFor(const string& file){
 for(int n=0;n<18000;n++){ifstream q(file);string line;if(getline(q,line)&&!line.empty()){remove(file.c_str());return line;}usleep(10000);}
 throw runtime_error("barrier timeout");
}
// Consume every input byte. Keep a partial record across block boundaries.
template<class T>void blocked(const char* path,const char* output,bool timed){
 auto cpu=clock();auto begin=Clock::now();
 ifstream in(path,ios::binary);check(bool(in),"open");
 T agg{};array<char,262144> block;int count=0,field=0,value=0,key=0,blocks=0;
 bool digit=false;
 while(in.read(block.data(),block.size())||in.gcount()){
  blocks++;
  for(const char *p=block.data(),*end=p+in.gcount();p!=end;p++){
   const unsigned x=unsigned(*p-'0');
   if(x<10){check(value<=1000000,"numeric overflow");value=value*10+int(x);digit=true;continue;}
   check(digit,"empty field");
   if(field==0){check(*p==','&&value==count,"sequence");}
   else if(field==1){check(*p==','&&value<1000,"key");key=value;}
   else {check(*p=='\n'&&value>=1&&value<=100000,"amount");add(agg,key,1,value);count++;}
   value=0;digit=false;if(++field==3)field=0;
  }
 }
 check(in.eof()&&!in.bad()&&field==0&&!digit&&(!timed||count==N),"truncated block stream");
 put(output,canon(agg));
 if(timed)metrics("bench",elapsed(begin),",\"batches\":"+to_string(blocks)+",\"batchChanges\":[],\"reader\":\"block-v1\"",cpu);
}
void fixture(string variant){
 if(variant=="dense"){blocked<Dense>("fixture.csv","fixture.out",false);return;}
 if(variant=="hash"){blocked<Hash>("fixture.csv","fixture.out",false);return;}
 ifstream f("fixture.csv");check(bool(f),"fixture");
 string line;Hash h;Dense d;int count=0;while(getline(f,line)){
  auto row=parse(line,count++);add(h,row.g,1,row.a);add(d,row.g,1,row.a);
 }
 check(variant=="reference"&&canon(h)==canon(d),"fixture mismatch");put("fixture.out",canon(h));
}
void benchCommand(string line){
 istringstream cmd(line);string kind;int workers,batch,adaptive;
 check(bool(cmd>>kind>>workers>>batch>>adaptive),"bad command");
 string extra;check(!(cmd>>extra)&& (adaptive==0||adaptive==1),"command schema");
 if(kind=="dense-block"||kind=="hash-block"){
  check(workers==1&&batch==1&&adaptive==0,"block config");
  if(kind=="dense-block")blocked<Dense>("txn.csv","bench.csv",true);
  else blocked<Hash>("txn.csv","bench.csv",true);
 }else if(kind=="hash")benchmark<Hash>("bench",workers,batch,adaptive);
 else if(kind=="dense")benchmark<Dense>("bench",workers,batch,adaptive);
 else throw runtime_error("bad operator");
}
int main(int argc,char**argv){
 try{
  umask(0077);check(argc>=2,"mode required");string mode=argv[1];
  if(mode=="fixture"){check(argc==3,"fixture mode");fixture(argv[2]);return 0;}
  if(mode=="generate"){generate();return 0;}
  if(mode=="bench"){check(argc==3,"invalid");benchCommand(argv[2]);return 0;}
  if(mode=="selftest"){
   Hash h; Dense d;
   check(canon(h)==canon(d),"empty");for(int i=0;i<50000;i++){add(h,999,1,100000);add(d,999,1,100000);}
   check(canon(h)==canon(d)&&canon(d)=="999,50000,5000000000\n","overflow");return 0;
  }
  string marker=to_string(Clock::now().time_since_epoch().count())+"-"+to_string(getpid());
  if(mode=="guest"){
   generate();put("schema","txn-v1/agg-v1");put("P0",marker);string cmd=waitFor("start");
   if(cmd!="capture"){put("memory-token",marker);benchCommand(cmd);waitFor("release");return 0;}
   auto snap=capture(marker);put("P50",marker);istringstream request(waitFor("resume"));
   string role;int index,delta;check(bool(request>>role>>index>>delta),"resume command");
   runBranch(snap,role,index,delta);waitFor("release");return 0;
  }
  check(mode=="local","mode");auto snap=capture(marker);put("P50",marker);local(snap,argc>2?stoi(argv[2]):0);return 0;
 }catch(exception&e){cerr<<e.what()<<endl;return 2;}
}
