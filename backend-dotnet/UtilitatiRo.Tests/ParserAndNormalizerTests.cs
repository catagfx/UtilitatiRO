using UtilitatiRo.Api.Models;
using UtilitatiRo.Api.Services;
using UtilitatiRo.Api.Workers;
using Xunit;

namespace UtilitatiRo.Tests;

public sealed class ParserAndNormalizerTests
{
    private const string SampleOpcomCsv = """
        "PIP si volum tranzactionat pentru ziua de livrare: 15/12/2026"

        "","Pret mediu [lei/MWh]","Volum [MWh]","Rezolutie"
        "ROPEX_DAM_Base (1-24)","1552.43","40387.8","PT15M"
        "ROPEX_DAM_Peak (33-80)","1629.32","22547.0","PT15M"
        "ROPEX_DAM_Off_Peak (1-32) & (81-96)","1475.53","17840.7","PT15M"

        "Zona de tranzactionare","Interval","Pret de Inchidere a Pietei [lei/MWh]","Volum Tranzactionat [MW]","Volum Tranzactionat pe cumparare [MW]","Volum Tranzactionat pe vanzare [MW]","Rezolutie"
        "Romania","1","1742.56","1094.0","1067.0","1094.0","PT15M"
        "Romania","2","1352.09","1118.5","1023.1","1118.5","PT15M"
        "Romania","3","1437.61","1158.5","993.9","1158.5","PT15M"
        "Romania","4","1358.94","1209.9","978.8","1209.9","PT15M"
        """;

    private const string SampleSenJson = """
        [{"row1_HARTASEN_DATA":"26/12/15 0:18:41"},{"CONS":"6544"},{"PROD":"6878"},{"SOLD":"-334"},{"NUCL":"1335"},{"GAZE":"2245"},{"APE":"1249"},{"EOLIAN":"1165"},{"CARB":"639"},{"FOTO":"-15"},{"BMASA":"72"},{"ISPOZ":"186"},{"VARN":"-412"},{"DOBR":"-416"},{"KOZL2":"-163"},{"SAND":"221"},{"BEKE1":"312"},{"VULC":"-409"},{"MUKA":"656"}]
        """;

    private const string SampleEntsoeXml = """
        <?xml version="1.0" encoding="UTF-8"?>
        <Publication_MarketDocument xmlns="urn:iec62325.351:tc57wg16:451-3:publicationdocument:7:3">
          <TimeSeries>
            <Period>
              <timeInterval><start>2026-12-14T22:00Z</start><end>2026-12-15T22:00Z</end></timeInterval>
              <resolution>PT60M</resolution>
              <Point><position>1</position><price.amount>275.40</price.amount></Point>
              <Point><position>2</position><price.amount>211.15</price.amount></Point>
            </Period>
          </TimeSeries>
        </Publication_MarketDocument>
        """;

    private const string SamplePpcHtml = """
        <html><body>
          <script>var tracking = "9.99 lei/kWh";</script>
          <h1>PPC Fix</h1>
          <p>Preț energie activă: <strong>0.925 lei/kWh</strong> (fără TVA), abonament 0,35 lei/zi cu TVA, preț final 1,68 lei/kWh.</p>
        </body></html>
        """;

    [Fact]
    public void OpcomCsvParser_ExtractsSummaryAndHourlyAggregation()
    {
        var parsed = OpcomPzuCollector.ParseCsv(SampleOpcomCsv, "2026-12-15");
        Assert.Equal("2026-12-15", parsed.DeliveryDate);
        Assert.Equal(1552.43, parsed.BaseRonMwh);
        Assert.Equal(1629.32, parsed.PeakRonMwh);
        Assert.Equal(4, parsed.Intervals.Count);

        var hourly = OpcomPzuCollector.AggregateHourly(parsed.Intervals);
        Assert.Single(hourly);
        Assert.Equal(1472.80, hourly[0].PriceRonMwh);
    }

    [Fact]
    public void TranselectricaParser_ExtractsMixAndCrossBorder()
    {
        var sen = TranselectricaCollector.ParsePayload(SampleSenJson);
        Assert.Equal("2026-12-15 00:18:41", sen.GridTimestamp);
        Assert.Equal(6544, sen.ConsumptionMw);
        Assert.Equal(-334, sen.BalanceMw);
        Assert.Equal(-991, sen.CrossBorder["Bulgaria"]);
        Assert.Equal(533, sen.CrossBorder["Ungaria"]);
        Assert.Equal(656, sen.CrossBorder["Ucraina"]);
    }

    [Fact]
    public void EntsoeXmlParser_ExtractsA44Points()
    {
        var pts = EntsoeCollector.ParseEntsoeA44Xml(SampleEntsoeXml);
        Assert.Equal(2, pts.Count);
        Assert.Equal(275.40, pts[0].EurMwh);
        Assert.Equal(211.15, pts[1].EurMwh);
    }

    [Fact]
    public void SupplierScraper_ExtractsPpcPricesIgnoringScripts()
    {
        var scraped = SupplierScraperCollector.ParsePpcOfferHtml("ppc-fix-online", "https://www.ppcenergy.ro/energie-electrica/ppc-fix/", SamplePpcHtml);
        Assert.Equal(0.925, scraped.ActiveEnergyNoVat);
        Assert.Equal(0.2893, scraped.DailySubscriptionNoVat);
        Assert.Equal(64, scraped.ContentHash.Length);
    }

    [Fact]
    public void Normalizer_Applies21PercentEnergyVatAndGasOugCap()
    {
        var zone = new DistributionZoneDto("deer-ts", "DEER TS", "Brașov", 0.279, 0.148, 0.0595, 0.0155);
        var elec = NormalizerService.ComputeOfferEstimate("electricitate", 0.595, 0.0, zone, 200, 0.21, true);
        Assert.Equal(247.32, elec.EstimatedMonthlyBillRon);

        var gas = NormalizerService.ComputeOfferEstimate("gaze", 0.345, 0.0, zone, 1000, 0.21, true, 0.31, "casnic");
        Assert.True(gas.GasCapApplied);
        Assert.Equal(310.0, gas.EstimatedMonthlyBillRon);
    }

    [Fact]
    public void BrmAndTtfGasParsers_ExtractWholesaleGasPrices()
    {
        const string sampleBrm = """
            [
              {"nameRo":"BRMGAS_DA16_M12_2026","avgPrice":396.0365,"qtyEn":73884.0},
              {"nameRo":"BRMGAS_WD15_M12_2026","avgPrice":392.7583,"qtyEn":6604.0},
              {"nameRo":"BRMWK_12-12-2026","avgPrice":419.42,"qtyEn":156192.0}
            ]
            """;
        var brm = BrmGasCollector.ParseBrmQuotesJson(sampleBrm, 5.3487);
        Assert.Equal(2, brm.Count);
        Assert.Contains(brm, p => p.Market == "BRM_GAS_DA" && p.DeliveryDate == "2026-12-16" && p.PriceRonMwh == 396.04);
        Assert.Contains(brm, p => p.Market == "BRM_GAS_WD" && p.DeliveryDate == "2026-12-15" && p.PriceRonMwh == 392.76);

        const string sampleTtf = """
            {"chart":{"result":[{"timestamp":[1797206400,1797292800],"indicators":{"quote":[{"close":[70.39,71.10]}]}}]}}
            """;
        var ttf = BrmGasCollector.ParseTtfYahooJson(sampleTtf, 5.3487);
        Assert.Equal(2, ttf.Count);
        Assert.Equal(71.10, ttf[^1].PriceEurMwh);
    }
}
