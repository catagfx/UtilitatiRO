FROM mcr.microsoft.com/dotnet/sdk:9.0 AS build
WORKDIR /src

COPY backend-dotnet/UtilitatiRo.Api/UtilitatiRo.Api.csproj UtilitatiRo.Api/
COPY backend-dotnet/UtilitatiRo.Tests/UtilitatiRo.Tests.csproj UtilitatiRo.Tests/
RUN dotnet restore UtilitatiRo.Api/UtilitatiRo.Api.csproj && \
    dotnet restore UtilitatiRo.Tests/UtilitatiRo.Tests.csproj

COPY backend-dotnet/ ./

# Rulăm suita completă de teste xUnit chiar în build-ul containerului!
RUN dotnet test UtilitatiRo.Tests/UtilitatiRo.Tests.csproj -c Release --no-restore --verbosity normal

RUN dotnet publish UtilitatiRo.Api/UtilitatiRo.Api.csproj -c Release -o /app/publish --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:9.0 AS runtime
WORKDIR /app
ENV ASPNETCORE_URLS=http://0.0.0.0:8787
ENV DATA_DIR=/app/data
ENV FRONTEND_DIST=/app/frontend/dist

COPY --from=build /app/publish ./
COPY data/ ./data/
COPY frontend/dist/ ./frontend/dist/

EXPOSE 8787
ENTRYPOINT ["dotnet", "UtilitatiRo.Api.dll"]
