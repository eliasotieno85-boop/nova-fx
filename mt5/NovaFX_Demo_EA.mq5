#property strict
#property version   "1.00"
#property description "Nova FX EMA 20/50 crossover demo-only Expert Advisor. Refuses non-demo accounts."

#include <Trade/Trade.mqh>

input string          InpSymbols = "EURUSD,GBPUSD,USDJPY,XAUUSD";
input ENUM_TIMEFRAMES InpTimeframe = PERIOD_M15;
input double          InpLots = 0.01;
input int             InpFastEMA = 20;
input int             InpSlowEMA = 50;
input int             InpATRPeriod = 14;
input double          InpStopATR = 1.5;
input double          InpRewardRisk = 2.0;
input int             InpMaxSpreadPoints = 35;
input ulong           InpMagic = 20261231;
input int             InpSlippagePoints = 20;

CTrade trade;
string symbols[];
int fastHandles[];
int slowHandles[];
int atrHandles[];
datetime lastBar[];

bool IsDemoAccount()
{
   return ((ENUM_ACCOUNT_TRADE_MODE)AccountInfoInteger(ACCOUNT_TRADE_MODE) == ACCOUNT_TRADE_MODE_DEMO);
}

bool HasOurPosition(const string symbol)
{
   for(int i=PositionsTotal()-1; i>=0; --i)
   {
      ulong ticket=PositionGetTicket(i);
      if(ticket==0) continue;
      if(PositionGetString(POSITION_SYMBOL)==symbol &&
         (ulong)PositionGetInteger(POSITION_MAGIC)==InpMagic)
         return true;
   }
   return false;
}

double NormalizeVolume(const string symbol, double lots)
{
   double minLot=SymbolInfoDouble(symbol,SYMBOL_VOLUME_MIN);
   double maxLot=SymbolInfoDouble(symbol,SYMBOL_VOLUME_MAX);
   double step=SymbolInfoDouble(symbol,SYMBOL_VOLUME_STEP);
   if(step<=0) return 0.0;
   double value=MathMax(minLot,MathMin(maxLot,lots));
   value=MathFloor(value/step+1e-8)*step;
   int digits=2;
   if(step<0.01) digits=3;
   if(step<0.001) digits=4;
   return NormalizeDouble(value,digits);
}

bool ReadValue(const int handle, const int shift, double &value)
{
   double buffer[];
   ArraySetAsSeries(buffer,true);
   if(CopyBuffer(handle,0,shift,1,buffer)!=1) return false;
   value=buffer[0];
   return true;
}

void CheckSymbol(const int index)
{
   string symbol=symbols[index];
   if(!SymbolSelect(symbol,true)) return;

   datetime bar=iTime(symbol,InpTimeframe,0);
   if(bar==0 || bar==lastBar[index]) return;
   lastBar[index]=bar;

   double fast1,fast2,slow1,slow2,atr;
   if(!ReadValue(fastHandles[index],1,fast1) ||
      !ReadValue(fastHandles[index],2,fast2) ||
      !ReadValue(slowHandles[index],1,slow1) ||
      !ReadValue(slowHandles[index],2,slow2) ||
      !ReadValue(atrHandles[index],1,atr)) return;

   bool bullish=(fast2<=slow2 && fast1>slow1);
   bool bearish=(fast2>=slow2 && fast1<slow1);
   if(!bullish && !bearish) return;
   if(HasOurPosition(symbol)) return;

   MqlTick tick;
   if(!SymbolInfoTick(symbol,tick) || tick.ask<=0 || tick.bid<=0) return;
   double point=SymbolInfoDouble(symbol,SYMBOL_POINT);
   int digits=(int)SymbolInfoInteger(symbol,SYMBOL_DIGITS);
   if(point<=0) return;
   if((tick.ask-tick.bid)/point > InpMaxSpreadPoints) return;

   double volume=NormalizeVolume(symbol,InpLots);
   if(volume<=0) return;
   double stopDistance=atr*InpStopATR;
   int stopsLevel=(int)SymbolInfoInteger(symbol,SYMBOL_TRADE_STOPS_LEVEL);
   stopDistance=MathMax(stopDistance,(stopsLevel+2)*point);
   double takeDistance=stopDistance*InpRewardRisk;
   double sl=0,tp=0;
   bool ok=false;

   trade.SetExpertMagicNumber(InpMagic);
   trade.SetDeviationInPoints(InpSlippagePoints);
   trade.SetTypeFillingBySymbol(symbol);

   if(bullish)
   {
      sl=NormalizeDouble(tick.ask-stopDistance,digits);
      tp=NormalizeDouble(tick.ask+takeDistance,digits);
      ok=trade.Buy(volume,symbol,0.0,sl,tp,"Nova FX EMA bullish crossover");
   }
   else if(bearish)
   {
      sl=NormalizeDouble(tick.bid+stopDistance,digits);
      tp=NormalizeDouble(tick.bid-takeDistance,digits);
      ok=trade.Sell(volume,symbol,0.0,sl,tp,"Nova FX EMA bearish crossover");
   }

   if(!ok)
      Print("Nova FX order failed for ",symbol,": ",trade.ResultRetcode()," ",trade.ResultRetcodeDescription());
   else
      Print("Nova FX DEMO order opened: ",symbol," volume=",DoubleToString(volume,2),
            " SL=",DoubleToString(sl,digits)," TP=",DoubleToString(tp,digits));
}

int OnInit()
{
   if(!IsDemoAccount())
   {
      Print("SAFETY STOP: Nova FX EA runs on DEMO accounts only. Initialization rejected.");
      return INIT_FAILED;
   }
   if(InpLots<=0 || InpFastEMA<2 || InpSlowEMA<=InpFastEMA ||
      InpATRPeriod<2 || InpStopATR<=0 || InpRewardRisk<=0)
      return INIT_PARAMETERS_INCORRECT;

   int count=StringSplit(InpSymbols,',',symbols);
   if(count<=0) return INIT_FAILED;
   ArrayResize(fastHandles,count);
   ArrayResize(slowHandles,count);
   ArrayResize(atrHandles,count);
   ArrayResize(lastBar,count);

   for(int i=0;i<count;i++)
   {
      StringTrimLeft(symbols[i]);
      StringTrimRight(symbols[i]);
      if(symbols[i]=="") continue;
      fastHandles[i]=iMA(symbols[i],InpTimeframe,InpFastEMA,0,MODE_EMA,PRICE_CLOSE);
      slowHandles[i]=iMA(symbols[i],InpTimeframe,InpSlowEMA,0,MODE_EMA,PRICE_CLOSE);
      atrHandles[i]=iATR(symbols[i],InpTimeframe,InpATRPeriod);
      lastBar[i]=0;
      if(fastHandles[i]==INVALID_HANDLE || slowHandles[i]==INVALID_HANDLE || atrHandles[i]==INVALID_HANDLE)
      {
         Print("Could not initialize indicators for ",symbols[i],". Check the broker's exact symbol name.");
         return INIT_FAILED;
      }
      SymbolSelect(symbols[i],true);
   }

   trade.SetExpertMagicNumber(InpMagic);
   Print("Nova FX DEMO EA active. EMA ",InpFastEMA,"/",InpSlowEMA,
         ", timeframe=",EnumToString(InpTimeframe),", fixed lots=",DoubleToString(InpLots,2),
         ". Live accounts are blocked.");
   return INIT_SUCCEEDED;
}

void OnTick()
{
   if(!IsDemoAccount())
   {
      Print("SAFETY STOP: account is no longer demo; EA removed.");
      ExpertRemove();
      return;
   }
   for(int i=0;i<ArraySize(symbols);i++)
      CheckSymbol(i);
}

void OnDeinit(const int reason)
{
   for(int i=0;i<ArraySize(fastHandles);i++)
   {
      if(fastHandles[i]!=INVALID_HANDLE) IndicatorRelease(fastHandles[i]);
      if(slowHandles[i]!=INVALID_HANDLE) IndicatorRelease(slowHandles[i]);
      if(atrHandles[i]!=INVALID_HANDLE) IndicatorRelease(atrHandles[i]);
   }
}
