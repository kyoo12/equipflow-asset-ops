FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

COPY requirements.txt .
RUN pip install --upgrade pip && pip install -r requirements.txt

COPY . .

EXPOSE 5000

CMD ["sh", "-c", "python -m app.bootstrap && exec gunicorn -w 2 --threads 8 --timeout 30 -b 0.0.0.0:5000 wsgi:app"]
