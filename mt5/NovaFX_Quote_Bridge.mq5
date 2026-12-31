#property strict
#property version   "1.00"
#property description "Nova FX read-only MT5 demo quote bridge. Does not place trades."

input string BridgeURL = "https://nova-fx-demo-ho9m.onrender.com/api/mt5/quotes";
input string BridgeKey = "PASTE_RENDER_BRIDGE_KEY_HERE";
input string SymbolsCSV = "EURUSD,GBPUSD,USDJPY,XAUUSD,USDKES";
input int PushIntervalSeconds = 5;

string CanonicalSymbol(string symbol)
{
   StringToUpper(symbol);
   string clean = "";
   for(int i=0; i<StringLen(symbol); i++)
   {
      ushort c = StringGetCharacter(symbol,i);
      if(c>='A' && c<='Z') clean += ShortToString(c);
   }
   if(StringLen(clean)>=6) return StringSubstr(clean,0,6);
   return clean;
}

void OnTimer()
{
   if(BridgeKey=="PASTE_RENDER_BRIDGE_KEY_HERE" || StringLen(BridgeKey)<32)
   {
      Print("Nova FX bridge: set the BridgeKey input before use.");
      return;
   }
   string symbols[];
   int count=StringSplit(SymbolsCSV,',',symbols);
   string items="";
   int sent=0;
   for(int i=0; i<count; i++)
   {
      string symbol=symbols[i];
      StringTrimLeft(symbol);
      StringTrimRight(symbol);
      if(symbol=="") continue;
      if(!SymbolSelect(symbol,true)) continue;
      MqlTick tick;
      if(!SymbolInfoTick(symbol,tick) || tick.bid<=0 || tick.ask<tick.bid) continue;
      string canonical=CanonicalSymbol(symbol);
      if(canonical!="EURUSD" && canonical!="GBPUSD" && canonical!="USDJPY" && canonical!="XAUUSD" && canonical!="USDKES") continue;
      int digits=(int)SymbolInfoInteger(symbol,SYMBOL_DIGITS);
      if(items!="") items+=",";
      items+="{\"symbol\":\""+canonical+"\",\"bid\":"+DoubleToString(tick.bid,digits)+",\"ask\":"+DoubleToString(tick.ask,digits)+",\"price\":"+DoubleToString((tick.bid+tick.ask)/2.0,digits)+"}";
      sent++;
   }
   if(sent==0)
   {
      Print("Nova FX bridge: no supported symbols currently have ticks. Check Market Watch and SymbolsCSV.");
      return;
   }
   string body="{\"server\":\""+AccountInfoString(ACCOUNT_SERVER)+"\",\"quotes\":["+items+"]}";
   char data[];
   StringToCharArray(body,data,0,WHOLE_ARRAY,CP_UTF8);
   ArrayResize(data,ArraySize(data)-1);
   char result[];
   string responseHeaders;
   string headers="Content-Type: application/json\r\nX-Nova-Bridge-Key: "+BridgeKey+"\r\n";
   ResetLastError();
   int status=WebRequest("POST",BridgeURL,headers,5000,data,result,responseHeaders);
   if(status<200 || status>=300)
      Print("Nova FX bridge POST failed. HTTP=",status," MT5 error=",GetLastError()," Response=",CharArrayToString(result));
}

int OnInit()
{
   int intervalSeconds=PushIntervalSeconds;
   if(intervalSeconds<2) intervalSeconds=2;
   EventSetTimer(intervalSeconds);
   Print("Nova FX read-only bridge started. No trade functions are used.");
   return INIT_SUCCEEDED;
}

void OnDeinit(const int reason)
{
   EventKillTimer();
}
