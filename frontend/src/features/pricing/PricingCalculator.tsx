import { useState } from 'react';
import { Calculator } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  calcMarginPct,
  calcMarkupPct,
  d,
  formatINR,
  priceFromMarginPct,
  priceFromMarkupPct,
  round2,
} from '@/lib/money';

export function PricingCalculator() {
  const [cost, setCost] = useState('100');
  const [selling, setSelling] = useState('125');
  const [taxPct, setTaxPct] = useState('12');

  const marginPct = calcMarginPct(cost, selling);
  const markupPct = calcMarkupPct(cost, selling);
  const profit = round2(d(selling).minus(d(cost)));
  const taxMultiplier = d(1).plus(d(taxPct).div(100));
  const sellingWithGst = round2(d(selling).mul(taxMultiplier));

  const applyMargin = (targetMargin: string) => {
    setSelling(priceFromMarginPct(cost, targetMargin));
  };

  const applyMarkup = (targetMarkup: string) => {
    setSelling(priceFromMarkupPct(cost, targetMarkup));
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Calculator className="h-5 w-5 text-primary" />
          <CardTitle>Pricing Calculator (Margin vs Markup)</CardTitle>
        </div>
        <p className="text-xs text-muted-foreground">
          Margin is profit divided by Selling Price. Markup is profit divided by Cost Price.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid sm:grid-cols-3 gap-3">
          <div className="space-y-1">
            <label className="text-xs font-medium">Cost Price (₹)</label>
            <Input
              type="number"
              step="0.01"
              value={cost}
              onChange={(e) => setCost(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium">Selling Price (₹)</label>
            <Input
              type="number"
              step="0.01"
              value={selling}
              onChange={(e) => setSelling(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium">GST / Tax %</label>
            <Input
              type="number"
              step="0.01"
              value={taxPct}
              onChange={(e) => setTaxPct(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
          <div className="rounded-lg border border-border p-3 bg-muted/40">
            <p className="text-xs text-muted-foreground">Net Profit / Unit</p>
            <p className="text-lg font-bold tabular-nums">{formatINR(profit)}</p>
          </div>
          <div className="rounded-lg border border-border p-3 bg-primary/5">
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">Margin %</p>
              <Badge variant="default">On Price</Badge>
            </div>
            <p className="text-lg font-bold tabular-nums text-primary">{marginPct}%</p>
          </div>
          <div className="rounded-lg border border-border p-3 bg-emerald-500/5">
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">Markup %</p>
              <Badge variant="success">On Cost</Badge>
            </div>
            <p className="text-lg font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
              {markupPct}%
            </p>
          </div>
          <div className="rounded-lg border border-border p-3 bg-muted/40">
            <p className="text-xs text-muted-foreground">Price + {taxPct}% GST</p>
            <p className="text-lg font-bold tabular-nums">{formatINR(sellingWithGst)}</p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 pt-1 text-xs">
          <span className="text-muted-foreground self-center mr-1">Quick targets:</span>
          {[15, 20, 25, 30].map((m) => (
            <button
              key={`m-${m}`}
              type="button"
              onClick={() => applyMargin(String(m))}
              className="px-2.5 py-1 rounded-md border border-border hover:bg-accent cursor-pointer"
            >
              {m}% Margin
            </button>
          ))}
          {[20, 35, 50].map((mk) => (
            <button
              key={`mk-${mk}`}
              type="button"
              onClick={() => applyMarkup(String(mk))}
              className="px-2.5 py-1 rounded-md border border-border hover:bg-accent cursor-pointer"
            >
              {mk}% Markup
            </button>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
